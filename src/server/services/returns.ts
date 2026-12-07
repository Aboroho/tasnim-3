import "server-only";

import { db } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { D, money, mul } from "@/lib/money";
import { receiveReturnedStock } from "@/server/services/inventory";
import { createOrder, nextFormattedNumber } from "@/server/services/orders";
import { writeAudit } from "@/server/services/audit";

export type CreateReturnInput = {
  orderId: string;
  actorId: string;
  source: "COURIER" | "CUSTOMER";
  reason?: string | null;
  items: { orderItemId: string; quantity: number; reason?: string | null }[];
};

export async function createReturn(input: CreateReturnInput) {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      storeId: true,
      bookingStatus: true,
      items: {
        select: {
          id: true,
          variantId: true,
          sku: true,
          quantity: true,
          dispatchedQty: true,
          deliveredQty: true,
          returnedQty: true,
          returnInProgressQty: true,
        },
      },
    },
  });
  if (!order) throw new NotFoundError("Order");
  if (!["DISPATCHED", "PARTIALLY_DELIVERED", "DELIVERED", "RETURN_IN_PROGRESS", "PARTIALLY_RETURNED", "RETURNED"].includes(order.status)) {
    throw new ConflictError("Returns can only be created for dispatched orders.");
  }

  const itemById = new Map(order.items.map((item) => [item.id, item]));
  const requested = input.items.filter((item) => item.quantity > 0);
  if (requested.length === 0) throw new ConflictError("Select at least one item to return.");

  for (const entry of requested) {
    const item = itemById.get(entry.orderItemId);
    if (!item) throw new NotFoundError("Order line");
    if (input.source === "CUSTOMER") {
      // Customer returns come back from a delivery that already happened.
      if (entry.quantity > item.deliveredQty - item.returnedQty) {
        throw new ConflictError(
          `Line ${item.sku}: only ${item.deliveredQty - item.returnedQty} delivered unit(s) can still be returned.`,
        );
      }
    } else {
      const availableToReturn = item.returnedQty + item.returnInProgressQty;
      if (entry.quantity > availableToReturn) {
        throw new ConflictError(
          `Line ${item.sku}: record the courier return outcome before creating a return for it.`,
        );
      }
    }
  }

  return db.$transaction(async (tx) => {
    const returnNumber = await nextFormattedNumber(tx, "returns", "RTN", 5);
    const created = await tx.return.create({
      data: {
        returnNumber,
        orderId: order.id,
        status: "PENDING",
        reason: input.reason ?? null,
        items: {
          create: requested.map((entry) => ({
            orderId: order.id,
            orderItemId: entry.orderItemId,
            variantId: itemById.get(entry.orderItemId)!.variantId,
            quantity: entry.quantity,
            reason: entry.reason ?? null,
          })),
        },
      },
    });

    if (input.source === "CUSTOMER") {
      for (const entry of requested) {
        await tx.orderItem.update({
          where: { id: entry.orderItemId },
          data: { returnedQty: { increment: entry.quantity } },
        });
      }
    }

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "return.create",
      entityType: "Return",
      entityId: created.id,
      storeId: order.storeId,
      after: { returnNumber, source: input.source, items: requested },
    });

    return created;
  });
}

export async function markReturnPhysicallyReceived(input: {
  returnId: string;
  actorId: string;
  courierReturnStatus?: string | null;
}) {
  const record = await db.return.findUnique({
    where: { id: input.returnId },
    select: { id: true, status: true, orderId: true, order: { select: { storeId: true } } },
  });
  if (!record) throw new NotFoundError("Return");
  if (record.status === "INSPECTED") throw new ConflictError("This return has already been inspected.");

  return db.$transaction(async (tx) => {
    await tx.return.update({
      where: { id: record.id },
      data: {
        status: "RECEIVED",
        receivedAt: new Date(),
        receivedById: input.actorId,
        ...(input.courierReturnStatus ? { courierReturnStatus: input.courierReturnStatus } : {}),
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "return.received",
      entityType: "Return",
      entityId: record.id,
      storeId: record.order.storeId,
    });
  });
}

/** Inspection decides what becomes sellable; nothing is restocked until this step. */
export async function inspectReturn(input: {
  returnId: string;
  actorId: string;
  lines: { returnItemId: string; acceptedQty: number; rejectedQty: number; note?: string | null }[];
}) {
  const record = await db.return.findUnique({
    where: { id: input.returnId },
    select: {
      id: true,
      status: true,
      orderId: true,
      order: { select: { storeId: true, orderNumber: true, bookingStatus: true } },
      items: {
        select: { id: true, variantId: true, quantity: true, acceptedQty: true, rejectedQty: true, inspection: { select: { id: true } } },
      },
    },
  });
  if (!record) throw new NotFoundError("Return");
  if (!["PENDING", "AWAITING_PHYSICAL_RECEIPT", "RECEIVED"].includes(record.status)) {
    throw new ConflictError("Only returns that are not yet inspected can be inspected.");
  }

  const itemById = new Map(record.items.map((item) => [item.id, item]));
  const lines = input.lines.filter((line) => line.acceptedQty > 0 || line.rejectedQty > 0);
  if (lines.length === 0) throw new ConflictError("Enter accepted or rejected quantities.");

  for (const line of lines) {
    const item = itemById.get(line.returnItemId);
    if (!item) throw new NotFoundError("Return line");
    if (item.inspection) throw new ConflictError("That line has already been inspected.");
    if (line.acceptedQty < 0 || line.rejectedQty < 0) throw new ConflictError("Quantities cannot be negative.");
    if (line.acceptedQty + line.rejectedQty !== item.quantity) {
      throw new ConflictError(
        `Line ${item.id}: accepted ${line.acceptedQty} + rejected ${line.rejectedQty} must equal the returned quantity ${item.quantity}.`,
      );
    }
  }

  const fromCourier = record.order.bookingStatus === "BOOKED";

  return db.$transaction(async (tx) => {
    for (const line of lines) {
      const item = itemById.get(line.returnItemId)!;
      const result =
        line.acceptedQty === item.quantity
          ? "ACCEPTED"
          : line.acceptedQty === 0
            ? "REJECTED"
            : "PARTIALLY_ACCEPTED";

      await tx.returnInspection.create({
        data: {
          returnItemId: item.id,
          result,
          acceptedQty: line.acceptedQty,
          rejectedQty: line.rejectedQty,
          note: line.note ?? null,
          inspectedById: input.actorId,
        },
      });
      await tx.returnItem.update({
        where: { id: item.id },
        data: { acceptedQty: line.acceptedQty, rejectedQty: line.rejectedQty },
      });

      await receiveReturnedStock(tx, {
        storeId: record.order.storeId,
        variantId: item.variantId,
        acceptedQty: line.acceptedQty,
        rejectedQty: line.rejectedQty,
        origin: fromCourier ? "COURIER_CUSTODY" : "NONE",
        orderId: record.orderId,
        returnId: record.id,
        createdById: input.actorId,
      });
    }

    await tx.return.update({
      where: { id: record.id },
      data: {
        status: "INSPECTED",
        inspectedAt: new Date(),
        inspectedById: input.actorId,
        receivedAt: new Date(),
        receivedById: input.actorId,
      },
    });

    const remaining = await tx.returnItem.count({
      where: { returnId: record.id, inspection: { is: null } },
    });
    if (remaining === 0) {
      const accepted = await tx.returnItem.aggregate({
        where: { returnId: record.id },
        _sum: { acceptedQty: true },
      });
      await tx.order.update({
        where: { id: record.orderId },
        data: {
          status: (accepted._sum.acceptedQty ?? 0) > 0 ? "PARTIALLY_RETURNED" : "RETURNED",
        },
      });
    }

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "return.inspect",
      entityType: "Return",
      entityId: record.id,
      storeId: record.order.storeId,
      after: { lines },
    });
  });
}

export async function listReturns(filters: { status?: string; page: number; pageSize: number; storeId?: string }) {
  const where = {
    ...(filters.status ? { status: filters.status as never } : {}),
    ...(filters.storeId ? { order: { storeId: filters.storeId } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.return.count({ where }),
    db.return.findMany({
      where,
      orderBy: { requestedAt: "desc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        returnNumber: true,
        status: true,
        reason: true,
        requestedAt: true,
        receivedAt: true,
        inspectedAt: true,
        order: { select: { id: true, orderNumber: true, customerName: true, store: { select: { name: true } } } },
        items: { select: { quantity: true, acceptedQty: true, rejectedQty: true, variant: { select: { sku: true } } } },
      },
    }),
  ]);
  return { rows, total };
}

export async function getReturnDetail(returnId: string) {
  const record = await db.return.findUnique({
    where: { id: returnId },
    select: {
      id: true,
      returnNumber: true,
      status: true,
      reason: true,
      courierReturnStatus: true,
      requestedAt: true,
      receivedAt: true,
      inspectedAt: true,
      note: true,
      order: {
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          customerPhone: true,
          status: true,
          bookingStatus: true,
          store: { select: { id: true, name: true } },
        },
      },
      items: {
        select: {
          id: true,
          quantity: true,
          acceptedQty: true,
          rejectedQty: true,
          reason: true,
          variant: { select: { id: true, sku: true, attributesText: true, product: { select: { name: true } } } },
          orderItem: { select: { id: true, unitPrice: true, sku: true } },
          inspection: {
            select: { result: true, acceptedQty: true, rejectedQty: true, note: true, inspectedAt: true },
          },
        },
      },
    },
  });
  if (!record) throw new NotFoundError("Return");
  return record;
}

export type ExchangeInput = {
  originalOrderId: string;
  actorId: string;
  note?: string | null;
  items: { originalOrderItemId: string; replacementVariantId: string; quantity: number }[];
};

/**
 * Creates an exchange with a linked replacement order. The original order is
 * never modified to represent the exchange.
 */
export async function createExchange(input: ExchangeInput) {
  const original = await db.order.findUnique({
    where: { id: input.originalOrderId },
    select: {
      id: true,
      orderNumber: true,
      storeId: true,
      channelId: true,
      status: true,
      customerId: true,
      customerName: true,
      customerPhone: true,
      deliveryAddress: true,
      deliveryArea: true,
      deliveryCity: true,
      items: { select: { id: true, unitPrice: true, quantity: true, deliveredQty: true, returnedQty: true, sku: true } },
    },
  });
  if (!original) throw new NotFoundError("Order");
  if (!["DELIVERED", "PARTIALLY_DELIVERED", "PARTIALLY_RETURNED", "RETURNED"].includes(original.status)) {
    throw new ConflictError("Exchanges are created from delivered orders.");
  }

  const itemById = new Map(original.items.map((item) => [item.id, item]));
  const requested = input.items.filter((item) => item.quantity > 0);
  if (requested.length === 0) throw new ConflictError("Select at least one replacement item.");

  for (const entry of requested) {
    const item = itemById.get(entry.originalOrderItemId);
    if (!item) throw new NotFoundError("Original order line");
    if (entry.quantity > item.quantity) {
      throw new ConflictError(`Line ${item.sku}: exchange quantity exceeds the ordered quantity.`);
    }
  }

  const replacementVariants = await db.productVariant.findMany({
    where: { id: { in: requested.map((item) => item.replacementVariantId) } },
    select: { id: true, sku: true, price: true, isActive: true, product: { select: { name: true, defaultPrice: true } } },
  });
  const variantById = new Map(replacementVariants.map((variant) => [variant.id, variant]));
  for (const entry of requested) {
    const variant = variantById.get(entry.replacementVariantId);
    if (!variant) throw new NotFoundError("Replacement variant");
    if (!variant.isActive) throw new ConflictError(`${variant.product.name} (${variant.sku}) is not available.`);
  }

  const replacementOrder = await createOrder({
    storeId: original.storeId,
    customerId: original.customerId,
    customerName: original.customerName,
    customerPhone: original.customerPhone,
    deliveryAddress: original.deliveryAddress,
    deliveryArea: original.deliveryArea,
    deliveryCity: original.deliveryCity,
    channelId: original.channelId,
    items: requested.map((entry) => {
      const variant = variantById.get(entry.replacementVariantId)!;
      return {
        variantId: entry.replacementVariantId,
        quantity: entry.quantity,
        unitPrice: (variant.price ?? variant.product.defaultPrice).toString(),
      };
    }),
    shippingCharge: "0",
    packagingCharge: "0",
    notes: `Exchange for ${original.orderNumber}`,
    isExchange: true,
    exchangeOfOrderId: original.id,
    createdById: input.actorId,
  });

  return db.$transaction(async (tx) => {
    const exchangeNumber = await nextFormattedNumber(tx, "exchanges", "EXC", 5);
    let priceDifference = D(0);
    const itemRows = requested.map((entry) => {
      const originalItem = itemById.get(entry.originalOrderItemId)!;
      const variant = variantById.get(entry.replacementVariantId)!;
      const replacementPrice = money(variant.price ?? variant.product.defaultPrice);
      const difference = money(mul(replacementPrice.minus(D(originalItem.unitPrice)), entry.quantity));
      priceDifference = priceDifference.plus(difference);
      return {
        originalOrderItemId: entry.originalOrderItemId,
        replacementVariantId: entry.replacementVariantId,
        quantity: entry.quantity,
        unitPrice: replacementPrice,
        priceDifference: difference,
      };
    });

    const exchange = await tx.exchange.create({
      data: {
        exchangeNumber,
        originalOrderId: original.id,
        replacementOrderId: replacementOrder.id,
        status: "PENDING",
        priceDifference: money(priceDifference),
        note: input.note ?? null,
        createdById: input.actorId,
        items: { createMany: { data: itemRows } },
      },
    });

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "exchange.create",
      entityType: "Exchange",
      entityId: exchange.id,
      storeId: original.storeId,
      after: { exchangeNumber, replacementOrderId: replacementOrder.id, priceDifference: priceDifference.toString() },
    });

    return exchange;
  });
}

export async function listExchanges(input: { storeId?: string; status?: string; page?: number; pageSize?: number } = {}) {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 20;
  const where = {
    ...(input.status ? { status: input.status as never } : {}),
    ...(input.storeId ? { originalOrder: { storeId: input.storeId } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.exchange.count({ where }),
    db.exchange.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    select: {
      id: true,
      exchangeNumber: true,
      status: true,
      priceDifference: true,
      createdAt: true,
      originalOrder: { select: { id: true, orderNumber: true, customerName: true } },
      replacementOrder: { select: { id: true, orderNumber: true, status: true } },
      items: { select: { quantity: true, priceDifference: true } },
      },
    }),
  ]);
  return { rows, total };
}

export async function markExchangeFulfilled(exchangeId: string, actorId: string) {
  const exchange = await db.exchange.findUnique({ where: { id: exchangeId }, select: { id: true, status: true } });
  if (!exchange) throw new NotFoundError("Exchange");
  if (exchange.status !== "PENDING") throw new ConflictError("This exchange is already closed.");
  return db.$transaction(async (tx) => {
    await tx.exchange.update({ where: { id: exchangeId }, data: { status: "FULFILLED" } });
    await writeAudit(tx, {
      actorId,
      action: "exchange.fulfil",
      entityType: "Exchange",
      entityId: exchangeId,
    });
  });
}
