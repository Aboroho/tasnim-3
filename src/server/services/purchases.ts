import "server-only";

import type { AdditionalCostType, CostAllocationMethod, Prisma } from "@/generated/prisma/client";
import { db, type DbClient } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { add, cost, D, money, mul } from "@/lib/money";
import { receiveStock } from "@/server/services/inventory";
import { writeAudit } from "@/server/services/audit";
import { nextFormattedNumber } from "@/server/services/orders";

export type PurchaseLineInput = {
  variantId: string;
  orderedQty: number;
  unitCost: string;
};

export type PurchaseCostInput = {
  label: string;
  amount: string;
  type: AdditionalCostType;
  allocationMethod: CostAllocationMethod;
  includeInValuation: boolean;
  /** Only for MANUAL allocation: itemId → amount. */
  manualAllocations?: Record<string, string>;
};

export type CreatePurchaseInput = {
  supplierId: string;
  storeId: string;
  purchaseDate: Date;
  notes?: string | null;
  items: PurchaseLineInput[];
  additionalCosts: PurchaseCostInput[];
  createdById: string;
};

import { computeCostAllocations } from "@/lib/allocation";

export { computeCostAllocations };

export async function createPurchase(input: CreatePurchaseInput) {
  if (input.items.length === 0)
    throw new ConflictError("Add at least one product to the purchase.");
  if (new Set(input.items.map((item) => item.variantId)).size !== input.items.length) {
    throw new ConflictError("The same variant appears more than once in this purchase.");
  }
  for (const item of input.items) {
    if (item.orderedQty <= 0) throw new ConflictError("Ordered quantity must be at least 1.");
    if (D(item.unitCost).isNegative()) throw new ConflictError("Unit cost cannot be negative.");
  }

  const supplier = await db.supplier.findUnique({
    where: { id: input.supplierId },
    select: { id: true },
  });
  if (!supplier) throw new NotFoundError("Supplier");

  const variants = await db.productVariant.findMany({
    where: { id: { in: input.items.map((item) => item.variantId) } },
    select: { id: true, sku: true, product: { select: { name: true } } },
  });
  if (variants.length !== input.items.length) throw new NotFoundError("Product variant");

  return db.$transaction(async (tx) => {
    const purchaseNumber = await nextFormattedNumber(tx, "purchases", "PO", 5);
    const purchase = await tx.purchase.create({
      data: {
        purchaseNumber,
        supplierId: input.supplierId,
        storeId: input.storeId,
        purchaseDate: input.purchaseDate,
        status: "DRAFT",
        notes: input.notes ?? null,
        createdById: input.createdById,
      },
    });

    const createdItems = [];
    for (const item of input.items) {
      const unitCost = money(item.unitCost);
      createdItems.push(
        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            variantId: item.variantId,
            orderedQty: item.orderedQty,
            unitCost,
            lineTotal: money(mul(unitCost, item.orderedQty)),
          },
        }),
      );
    }

    const costs = await Promise.all(
      input.additionalCosts
        .filter((purchaseCost) => D(purchaseCost.amount).greaterThan(0))
        .map((purchaseCost) =>
          tx.purchaseAdditionalCost.create({
            data: {
              purchaseId: purchase.id,
              label: purchaseCost.label,
              amount: money(purchaseCost.amount),
              type: purchaseCost.type,
              allocationMethod: purchaseCost.allocationMethod,
              includeInValuation: purchaseCost.includeInValuation,
            },
          }),
        ),
    );

    const { perItem, perCost } = computeCostAllocations({
      items: createdItems.map((item) => ({
        id: item.id,
        orderedQty: item.orderedQty,
        unitCost: item.unitCost,
      })),
      costs: costs.map((purchaseCost) => ({
        amount: purchaseCost.amount,
        type: purchaseCost.type,
        allocationMethod: purchaseCost.allocationMethod,
        manualAllocations: input.additionalCosts.find((entry) => entry.label === purchaseCost.label)
          ?.manualAllocations,
      })),
    });

    for (const [itemId, allocated] of perItem) {
      await tx.purchaseItem.update({ where: { id: itemId }, data: { allocatedCost: allocated } });
    }
    for (const entry of perCost) {
      const purchaseCost = costs[entry.index];
      if (!purchaseCost) continue;
      for (const [itemId, amount] of entry.allocations) {
        await tx.purchaseCostAllocation.create({
          data: { additionalCostId: purchaseCost.id, purchaseItemId: itemId, amount },
        });
      }
    }

    const additionalCostTotal = costs
      .filter((purchaseCost) => purchaseCost.includeInValuation)
      .reduce((total, purchaseCost) => total.plus(purchaseCost.amount), D(0));
    const subtotal = createdItems.reduce((total, item) => total.plus(item.lineTotal), D(0));

    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        subtotal: money(subtotal),
        additionalCostTotal: money(additionalCostTotal),
        landedCostTotal: money(add(subtotal, additionalCostTotal)),
      },
    });

    await writeAudit(tx, {
      actorId: input.createdById,
      action: "purchase.create",
      entityType: "Purchase",
      entityId: purchase.id,
      storeId: input.storeId,
      after: { purchaseNumber, items: createdItems.length },
    });

    return purchase;
  });
}

export async function confirmPurchase(purchaseId: string, actorId: string) {
  const purchase = await db.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, status: true, storeId: true },
  });
  if (!purchase) throw new NotFoundError("Purchase");
  if (purchase.status !== "DRAFT")
    throw new ConflictError("Only draft purchases can be confirmed.");

  return db.$transaction(async (tx) => {
    await tx.purchase.update({
      where: { id: purchaseId },
      data: { status: "CONFIRMED", confirmedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId,
      action: "purchase.confirm",
      entityType: "Purchase",
      entityId: purchaseId,
      storeId: purchase.storeId,
    });
  });
}

export type ReceiveLine = { purchaseItemId: string; quantity: number; discrepancyNote?: string };

/**
 * Records a receipt (full or partial). Only physically received quantities
 * increase inventory, and their landed cost updates the business-wide WAC.
 */
export async function receivePurchase(input: {
  purchaseId: string;
  storeId: string;
  actorId: string;
  lines: ReceiveLine[];
  note?: string;
}) {
  const purchase = await db.purchase.findFirst({
    where: { id: input.purchaseId, storeId: input.storeId },
    select: {
      id: true,
      purchaseNumber: true,
      status: true,
      storeId: true,
      items: {
        select: {
          id: true,
          variantId: true,
          orderedQty: true,
          receivedQty: true,
          unitCost: true,
          allocatedCost: true,
          variant: { select: { sku: true } },
        },
      },
    },
  });
  if (!purchase) throw new NotFoundError("Purchase");
  if (!["CONFIRMED", "PARTIALLY_RECEIVED"].includes(purchase.status)) {
    throw new ConflictError("Confirm the purchase before receiving stock.");
  }

  const itemById = new Map(purchase.items.map((item) => [item.id, item]));
  const lines = input.lines.filter((line) => line.quantity > 0);

  for (const line of lines) {
    const item = itemById.get(line.purchaseItemId);
    if (!item) throw new NotFoundError("Purchase line");
    const remaining = item.orderedQty - item.receivedQty;
    if (line.quantity > remaining) {
      throw new ConflictError(
        `Line ${item.variant.sku}: only ${remaining} of ${item.orderedQty} units remain to be received.`,
      );
    }
  }

  return db.$transaction(async (tx) => {
    const receiptNumber = await nextFormattedNumber(tx, "purchase_receipts", "GRN", 5);
    const receipt = await tx.purchaseReceipt.create({
      data: {
        purchaseId: purchase.id,
        receiptNumber,
        receivedById: input.actorId,
        note: input.note ?? null,
        totalQty: lines.reduce((total, line) => total + line.quantity, 0),
      },
    });

    for (const line of lines) {
      const item = itemById.get(line.purchaseItemId)!;
      // Landed unit cost = supplier unit cost + allocated share of inventory-related costs.
      const landedUnitCost = cost(
        add(D(item.unitCost), D(item.allocatedCost).dividedBy(item.orderedQty)),
      );

      await tx.purchaseReceiptItem.create({
        data: {
          receiptId: receipt.id,
          purchaseItemId: item.id,
          quantity: line.quantity,
          unitLandedCost: landedUnitCost,
          discrepancyNote: line.discrepancyNote ?? null,
        },
      });

      await receiveStock(tx, {
        storeId: purchase.storeId,
        variantId: item.variantId,
        quantity: line.quantity,
        unitLandedCost: landedUnitCost,
        referenceType: "PURCHASE_RECEIPT",
        referenceId: receipt.id,
        note: `Received against ${purchase.purchaseNumber}`,
        createdById: input.actorId,
      });

      await tx.purchaseItem.update({
        where: { id: item.id },
        data: { receivedQty: { increment: line.quantity } },
      });
    }

    const refreshed = await tx.purchaseItem.findMany({
      where: { purchaseId: purchase.id },
      select: { orderedQty: true, receivedQty: true },
    });
    const fullyReceived = refreshed.every((item) => item.receivedQty >= item.orderedQty);
    const anyReceived = refreshed.some((item) => item.receivedQty > 0);

    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        status: fullyReceived ? "RECEIVED" : anyReceived ? "PARTIALLY_RECEIVED" : purchase.status,
        receivedCompleteAt: fullyReceived ? new Date() : null,
      },
    });

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "purchase.receive",
      entityType: "Purchase",
      entityId: purchase.id,
      storeId: purchase.storeId,
      after: { receiptNumber, lines },
    });

    return receipt;
  });
}

export async function listPurchases(filters: {
  storeId?: string;
  search?: string;
  status?: string;
  supplierId?: string;
  page: number;
  pageSize: number;
}) {
  const where: Prisma.PurchaseWhereInput = {
    ...(filters.storeId ? { storeId: filters.storeId } : {}),
    ...(filters.status ? { status: filters.status as Prisma.PurchaseWhereInput["status"] } : {}),
    ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
    ...(filters.search
      ? {
          OR: [
            { purchaseNumber: { contains: filters.search } },
            { supplier: { name: { contains: filters.search } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    db.purchase.count({ where }),
    db.purchase.findMany({
      where,
      orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        purchaseNumber: true,
        purchaseDate: true,
        status: true,
        subtotal: true,
        additionalCostTotal: true,
        landedCostTotal: true,
        supplier: { select: { name: true } },
        store: { select: { name: true } },
        items: { select: { orderedQty: true, receivedQty: true } },
        receipts: { select: { id: true, receiptNumber: true, receivedAt: true } },
      },
    }),
  ]);

  return { rows, total };
}

export async function getPurchaseDetail(purchaseId: string) {
  const purchase = await db.purchase.findUnique({
    where: { id: purchaseId },
    select: {
      id: true,
      purchaseNumber: true,
      purchaseDate: true,
      status: true,
      notes: true,
      subtotal: true,
      additionalCostTotal: true,
      landedCostTotal: true,
      confirmedAt: true,
      receivedCompleteAt: true,
      createdAt: true,
      supplier: { select: { id: true, name: true, phone: true } },
      store: { select: { id: true, name: true } },
      items: {
        orderBy: { id: "asc" },
        select: {
          id: true,
          orderedQty: true,
          receivedQty: true,
          unitCost: true,
          allocatedCost: true,
          lineTotal: true,
          variant: {
            select: {
              id: true,
              sku: true,
              attributesText: true,
              product: { select: { id: true, name: true } },
            },
          },
          receiptItems: {
            select: {
              quantity: true,
              unitLandedCost: true,
              discrepancyNote: true,
              receipt: { select: { receiptNumber: true, receivedAt: true } },
            },
            orderBy: { receipt: { receivedAt: "asc" } },
          },
        },
      },
      additionalCosts: {
        select: {
          id: true,
          label: true,
          amount: true,
          type: true,
          allocationMethod: true,
          includeInValuation: true,
          allocations: { select: { purchaseItemId: true, amount: true } },
        },
      },
      receipts: {
        orderBy: { receivedAt: "desc" },
        select: {
          id: true,
          receiptNumber: true,
          receivedAt: true,
          note: true,
          totalQty: true,
          items: {
            select: {
              quantity: true,
              unitLandedCost: true,
              purchaseItem: { select: { variant: { select: { sku: true } } } },
            },
          },
        },
      },
    },
  });
  if (!purchase) throw new NotFoundError("Purchase");
  return purchase;
}

export async function supplierOptions() {
  return db.supplier.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, phone: true },
  });
}

export async function listSuppliers(search?: string) {
  return db.supplier.findMany({
    where: search
      ? { OR: [{ name: { contains: search } }, { phone: { contains: search } }] }
      : undefined,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      contactName: true,
      phone: true,
      email: true,
      country: true,
      isActive: true,
      _count: { select: { purchases: true } },
    },
  });
}

export async function createSupplier(input: {
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  country?: string | null;
  notes?: string | null;
  actorId: string;
}) {
  const existing = await db.supplier.findUnique({
    where: { name: input.name.trim() },
    select: { id: true },
  });
  if (existing) throw new ConflictError("A supplier with that name already exists.");
  return db.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        name: input.name.trim(),
        contactName: input.contactName ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        country: input.country || "China",
        notes: input.notes ?? null,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "supplier.create",
      entityType: "Supplier",
      entityId: supplier.id,
      after: { name: supplier.name },
    });
    return supplier;
  });
}

export async function supplierHistory(supplierId: string) {
  return db.purchase.findMany({
    where: { supplierId },
    orderBy: { purchaseDate: "desc" },
    take: 20,
    select: {
      id: true,
      purchaseNumber: true,
      purchaseDate: true,
      status: true,
      landedCostTotal: true,
    },
  });
}

export async function purchaseVariantOptions(storeId: string) {
  const variants = await db.productVariant.findMany({
    where: { isActive: true, product: { status: "ACTIVE" } },
    orderBy: [{ product: { name: "asc" } }, { sku: "asc" }],
    take: 500,
    select: {
      id: true,
      sku: true,
      attributesText: true,
      price: true,
      avgCost: true,
      product: { select: { name: true } },
      balances: { where: { storeId }, select: { onHand: true, reserved: true } },
    },
  });
  return variants.map((variant) => ({
    id: variant.id,
    sku: variant.sku,
    productName: variant.product.name,
    label: variant.attributesText || "Standard variant",
    price: variant.price,
    avgCost: variant.avgCost,
    available: (variant.balances[0]?.onHand ?? 0) - (variant.balances[0]?.reserved ?? 0),
  }));
}

export async function purchaseStats(storeId: string) {
  const [pending, partial] = await Promise.all([
    db.purchase.count({ where: { storeId, status: "CONFIRMED" } }),
    db.purchase.count({ where: { storeId, status: "PARTIALLY_RECEIVED" } }),
  ]);
  return { pending, partial };
}

export async function txPurchaseClient(): Promise<DbClient> {
  return db;
}
