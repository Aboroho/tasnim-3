import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

export type ReportRange = { from: Date; to: Date };

function rangeWhere(range: ReportRange) {
  return { gte: range.from, lte: range.to };
}

/** Sales totals grouped by Dhaka calendar day. */
export async function salesByDate(range: ReportRange, storeId?: string) {
  const rows = await db.$queryRaw<
    Array<{
      day: string;
      orders: bigint | number;
      gross: Prisma.Decimal;
      discounts: Prisma.Decimal;
    }>
  >`
    SELECT DATE(CONVERT_TZ(\`placedAt\`, '+00:00', '+06:00')) AS day,
           COUNT(*) AS orders,
           COALESCE(SUM(\`totalAmount\`), 0) AS gross,
           COALESCE(SUM(\`lineDiscountTotal\` + \`orderDiscount\`), 0) AS discounts
    FROM \`Order\`
    WHERE \`placedAt\` >= ${range.from} AND \`placedAt\` <= ${range.to}
      AND \`status\` NOT IN ('CANCELLED')
      ${storeId ? Prisma.sql`AND \`storeId\` = ${storeId}` : Prisma.empty}
    GROUP BY day
    ORDER BY day DESC
  `;
  return rows.map((row) => ({
    day: String(row.day),
    orders: Number(row.orders),
    gross: row.gross,
    discounts: row.discounts,
  }));
}

export async function salesByStore(range: ReportRange) {
  const rows = await db.order.groupBy({
    by: ["storeId"],
    where: { placedAt: rangeWhere(range), status: { not: "CANCELLED" } },
    _count: { _all: true },
    _sum: { totalAmount: true },
  });
  const stores = await db.store.findMany({ select: { id: true, name: true } });
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  return rows.map((row) => ({
    storeId: row.storeId,
    storeName: storeName.get(row.storeId) ?? "—",
    orders: row._count._all,
    total: row._sum.totalAmount ?? new Prisma.Decimal(0),
  }));
}

export async function salesByChannel(range: ReportRange, storeId?: string) {
  const rows = await db.order.groupBy({
    by: ["channelId"],
    where: {
      placedAt: rangeWhere(range),
      status: { not: "CANCELLED" },
      ...(storeId ? { storeId } : {}),
    },
    _count: { _all: true },
    _sum: { totalAmount: true },
  });
  const channels = await db.salesChannel.findMany({ select: { id: true, name: true } });
  const names = new Map(channels.map((channel) => [channel.id, channel.name]));
  return rows.map((row) => ({
    channel: names.get(row.channelId) ?? "—",
    orders: row._count._all,
    total: row._sum.totalAmount ?? new Prisma.Decimal(0),
  }));
}

export async function salesByVariant(range: ReportRange, storeId?: string, limit = 50) {
  const rows = await db.$queryRaw<
    Array<{
      sku: string;
      product: string;
      variant: string | null;
      qty: bigint | number;
      gross: Prisma.Decimal;
      cost: Prisma.Decimal;
    }>
  >`
    SELECT oi.\`sku\` AS sku,
           oi.\`productName\` AS product,
           oi.\`variantName\` AS variant,
           COALESCE(SUM(oi.\`quantity\`), 0) AS qty,
           COALESCE(SUM(oi.\`lineTotal\`), 0) AS gross,
           COALESCE(SUM(oi.\`unitCostSnapshot\` * oi.\`quantity\`), 0) AS cost
    FROM \`OrderItem\` oi
    JOIN \`Order\` o ON o.\`id\` = oi.\`orderId\`
    WHERE o.\`placedAt\` >= ${range.from} AND o.\`placedAt\` <= ${range.to}
      AND o.\`status\` NOT IN ('CANCELLED')
      ${storeId ? Prisma.sql`AND o.\`storeId\` = ${storeId}` : Prisma.empty}
    GROUP BY oi.\`sku\`, oi.\`productName\`, oi.\`variantName\`
    ORDER BY gross DESC
    LIMIT ${limit}
  `;
  return rows.map((row) => ({
    sku: row.sku,
    product: row.product,
    variant: row.variant,
    quantity: Number(row.qty),
    gross: row.gross,
    cost: row.cost,
  }));
}

export async function ordersByStatus(storeId?: string) {
  const rows = await db.order.groupBy({
    by: ["status"],
    where: storeId ? { storeId } : undefined,
    _count: { _all: true },
    _sum: { totalAmount: true },
  });
  return rows
    .map((row) => ({ status: row.status, count: row._count._all, total: row._sum.totalAmount }))
    .sort((a, b) => b.count - a.count);
}

export async function courierOutcomes() {
  const rows = await db.courierBooking.groupBy({
    by: ["latestCourierStatus"],
    _count: { _all: true },
  });
  return rows
    .map((row) => ({ status: row.latestCourierStatus ?? "unknown", count: row._count._all }))
    .sort((a, b) => b.count - a.count);
}

export async function returnsSummary(range: ReportRange) {
  const [total, accepted, rejected] = await Promise.all([
    db.returnItem.aggregate({
      where: { return: { requestedAt: rangeWhere(range) } },
      _sum: { quantity: true },
      _count: { _all: true },
    }),
    db.returnItem.aggregate({
      where: { return: { requestedAt: rangeWhere(range) } },
      _sum: { acceptedQty: true },
    }),
    db.returnItem.aggregate({
      where: { return: { requestedAt: rangeWhere(range) } },
      _sum: { rejectedQty: true },
    }),
  ]);
  return {
    lines: total._count._all,
    quantity: total._sum.quantity ?? 0,
    accepted: accepted._sum.acceptedQty ?? 0,
    rejected: rejected._sum.rejectedQty ?? 0,
  };
}

export async function inventoryBalanceReport(input: {
  storeId?: string;
  search?: string;
  lowOnly?: boolean;
  threshold?: number;
  page: number;
  pageSize: number;
}) {
  const where: Prisma.InventoryBalanceWhereInput = {
    ...(input.storeId ? { storeId: input.storeId } : {}),
    ...(input.search
      ? {
          variant: {
            OR: [
              { sku: { contains: input.search } },
              { product: { name: { contains: input.search } } },
            ],
          },
        }
      : {}),
    ...(input.lowOnly ? { onHand: { lte: input.threshold ?? 5 } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.inventoryBalance.count({ where }),
    db.inventoryBalance.findMany({
      where,
      orderBy: [{ onHand: "asc" }, { variantId: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        onHand: true,
        reserved: true,
        courierCustody: true,
        transferInTransit: true,
        returnInProgress: true,
        damaged: true,
        store: { select: { name: true } },
        variant: {
          select: {
            id: true,
            sku: true,
            attributesText: true,
            avgCost: true,
            price: true,
            product: { select: { name: true } },
          },
        },
      },
    }),
  ]);
  return { rows, total };
}

/** Inventory overview is product-paginated, while every balance stays attached
 * to its exact variant and active store. Expanded rows use one batched relation query.
 */
export async function inventoryProductBalanceReport(input: {
  storeId: string;
  search?: string;
  lowOnly?: boolean;
  threshold?: number;
  page: number;
  pageSize: number;
}) {
  const balanceWhere: Prisma.InventoryBalanceWhereInput = {
    storeId: input.storeId,
    ...(input.lowOnly ? { onHand: { lte: input.threshold ?? 5 } } : {}),
  };
  const where: Prisma.ProductWhereInput = {
    ...(input.search
      ? {
          OR: [
            { name: { contains: input.search } },
            { baseSku: { contains: input.search } },
            { variants: { some: { sku: { contains: input.search } } } },
          ],
        }
      : {}),
    ...(input.lowOnly ? { variants: { some: { balances: { some: balanceWhere } } } } : {}),
  };
  const [total, products] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        name: true,
        baseSku: true,
        category: { select: { name: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
        variants: {
          orderBy: { sku: "asc" },
          select: {
            id: true,
            sku: true,
            attributesText: true,
            imageUrl: true,
            avgCost: true,
            balances: {
              where: { storeId: input.storeId },
              select: {
                onHand: true,
                reserved: true,
                courierCustody: true,
                transferInTransit: true,
                returnInProgress: true,
                damaged: true,
              },
            },
          },
        },
      },
    }),
  ]);
  return { rows: products, total };
}

export async function inventoryMovementsReport(input: {
  storeId?: string;
  variantId?: string;
  type?: string;
  from?: Date | null;
  to?: Date | null;
  page: number;
  pageSize: number;
}) {
  const where: Prisma.InventoryMovementWhereInput = {
    ...(input.storeId ? { storeId: input.storeId } : {}),
    ...(input.variantId ? { variantId: input.variantId } : {}),
    ...(input.type ? { type: input.type as Prisma.InventoryMovementWhereInput["type"] } : {}),
    ...(input.from || input.to
      ? {
          createdAt: {
            ...(input.from ? { gte: input.from } : {}),
            ...(input.to ? { lte: input.to } : {}),
          },
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.inventoryMovement.count({ where }),
    db.inventoryMovement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        createdAt: true,
        type: true,
        quantity: true,
        onHandDelta: true,
        reservedDelta: true,
        courierCustodyDelta: true,
        onHandAfter: true,
        reservedAfter: true,
        referenceType: true,
        referenceId: true,
        note: true,
        store: { select: { name: true } },
        variant: { select: { sku: true, product: { select: { name: true } } } },
      },
    }),
  ]);
  return { rows, total };
}

export async function purchaseReport(range: ReportRange) {
  const rows = await db.purchase.findMany({
    where: { purchaseDate: rangeWhere(range) },
    orderBy: { purchaseDate: "desc" },
    take: 100,
    select: {
      id: true,
      purchaseNumber: true,
      purchaseDate: true,
      status: true,
      landedCostTotal: true,
      supplier: { select: { name: true } },
      store: { select: { name: true } },
    },
  });
  const totals = await db.purchase.aggregate({
    where: { purchaseDate: rangeWhere(range), status: { not: "CANCELLED" } },
    _sum: { landedCostTotal: true },
    _count: { _all: true },
  });
  return { rows, total: totals._sum.landedCostTotal, count: totals._count._all };
}

export async function settlementReport(range: ReportRange) {
  const allocations = await db.paymentSettlementAllocation.findMany({
    where: { confirmedAt: rangeWhere(range) },
    orderBy: { confirmedAt: "desc" },
    take: 100,
    select: {
      id: true,
      paymentBatchRef: true,
      collectedAmount: true,
      courierCharge: true,
      returnCharge: true,
      otherDeduction: true,
      netPayable: true,
      confirmedAt: true,
      order: { select: { id: true, orderNumber: true, customerName: true } },
    },
  });
  const totals = await db.paymentSettlementAllocation.aggregate({
    where: { confirmedAt: rangeWhere(range) },
    _sum: {
      collectedAmount: true,
      courierCharge: true,
      returnCharge: true,
      otherDeduction: true,
      netPayable: true,
    },
    _count: { _all: true },
  });
  return { allocations, totals };
}

export async function customerOrderHistory(customerId: string) {
  const [customer, orders] = await Promise.all([
    db.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        name: true,
        primaryPhone: true,
        altPhone: true,
        email: true,
        notes: true,
        isBlocked: true,
        createdAt: true,
        addresses: {
          select: { id: true, label: true, address: true, area: true, city: true, isDefault: true },
        },
      },
    }),
    db.order.findMany({
      where: { customerId },
      orderBy: { placedAt: "desc" },
      take: 50,
      select: {
        id: true,
        orderNumber: true,
        placedAt: true,
        status: true,
        totalAmount: true,
        settlementStatus: true,
        store: { select: { name: true } },
        items: { select: { quantity: true } },
      },
    }),
  ]);
  return { customer, orders };
}

export async function unsettledOrders(storeId?: string, limit = 25) {
  return db.order.findMany({
    where: {
      bookingStatus: "BOOKED",
      settlementStatus: { not: "CONFIRMED" },
      status: {
        in: [
          "DISPATCHED",
          "PARTIALLY_DELIVERED",
          "DELIVERED",
          "RETURN_IN_PROGRESS",
          "PARTIALLY_RETURNED",
          "RETURNED",
        ],
      },
      ...(storeId ? { storeId } : {}),
    },
    orderBy: { dispatchedAt: "asc" },
    take: limit,
    select: {
      id: true,
      orderNumber: true,
      customerName: true,
      totalAmount: true,
      codAmount: true,
      dispatchedAt: true,
      bookings: { select: { latestCourierStatus: true }, take: 1 },
    },
  });
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escape = (value: string | number | null | undefined) => {
    const text = value === null || value === undefined ? "" : String(value);
    if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  };
  return [headers.map(escape).join(","), ...rows.map((row) => row.map(escape).join(","))].join(
    "\r\n",
  );
}
