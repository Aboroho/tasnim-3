import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { InternalOrderStatus } from "@/generated/prisma/enums";
import { db, type DbClient } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, StockError } from "@/server/errors";
import { add, D, money, mul, sub, sum } from "@/lib/money";
import { normalizeBdPhone } from "@/lib/phone";
import { attributesText } from "@/lib/sku";
import { bulkOrderTransitionError } from "@/lib/order-status";
import {
  dispatchReservedStock,
  markReturnInProgress,
  releaseOrderReservations,
  reserveStock,
  variantUnitCost,
} from "@/server/services/inventory";
import { writeAudit } from "@/server/services/audit";

export async function nextSequence(tx: DbClient, key: string): Promise<number> {
  await tx.$executeRaw`
    INSERT INTO \`Sequence\` (\`key\`, \`value\`)
    VALUES (${key}, LAST_INSERT_ID(1))
    ON DUPLICATE KEY UPDATE \`value\` = LAST_INSERT_ID(\`value\` + 1)
  `;
  const rows = await tx.$queryRaw<
    Array<{ value: bigint | number }>
  >`SELECT LAST_INSERT_ID() AS value`;
  return Number(rows[0]?.value ?? 1);
}

export async function nextFormattedNumber(
  tx: DbClient,
  key: string,
  prefix: string,
  pad = 6,
): Promise<string> {
  const value = await nextSequence(tx, key);
  return `${prefix}-${String(value).padStart(pad, "0")}`;
}

export type OrderLineInput = {
  variantId: string;
  quantity: number;
  unitPrice: string;
  lineDiscount?: string;
};

export type CreateOrderInput = {
  storeId: string;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  customerAltPhone?: string | null;
  deliveryAddress: string;
  deliveryArea?: string | null;
  deliveryCity?: string | null;
  channelId: string;
  placedAt?: Date;
  items: OrderLineInput[];
  orderDiscount?: string;
  shippingCharge?: string;
  packagingCharge?: string;
  codAmount?: string;
  notes?: string | null;
  status?: InternalOrderStatus;
  isExchange?: boolean;
  exchangeOfOrderId?: string | null;
  createdById: string;
};

function orderTotals(input: {
  items: { quantity: number; unitPrice: Prisma.Decimal; lineDiscount: Prisma.Decimal }[];
  orderDiscount: Prisma.Decimal;
  shippingCharge: Prisma.Decimal;
  packagingCharge: Prisma.Decimal;
}) {
  const lineTotals = input.items.map((item) =>
    money(sub(mul(item.unitPrice, item.quantity), item.lineDiscount)),
  );
  const lineDiscountTotal = sum(input.items.map((item) => item.lineDiscount));
  const subtotal = sum(lineTotals);
  const total = money(
    add(sub(subtotal, input.orderDiscount), input.shippingCharge, input.packagingCharge),
  );
  return { lineTotals, lineDiscountTotal, subtotal, total };
}

export async function createOrder(input: CreateOrderInput) {
  if (input.items.length === 0) throw new ConflictError("Add at least one product to the order.");

  const channel = await db.salesChannel.findFirst({
    where: { id: input.channelId, isActive: true },
    select: { id: true },
  });
  if (!channel) throw new ConflictError("Select a valid sales channel.");

  const phone = normalizeBdPhone(input.customerPhone);
  if (!phone) throw new ConflictError("Enter a valid Bangladeshi mobile number (01XXXXXXXXX).");

  const variantIds = input.items.map((item) => item.variantId);
  if (new Set(variantIds).size !== variantIds.length) {
    throw new ConflictError("The same variant appears twice. Combine the quantities instead.");
  }

  const variants = await db.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: {
      id: true,
      sku: true,
      price: true,
      isActive: true,
      avgCost: true,
      attributesText: true,
      product: { select: { id: true, name: true, status: true, defaultPrice: true } },
      attributeValues: { select: { attributeName: true, valueSnapshot: true } },
    },
  });
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  for (const item of input.items) {
    const variant = variantById.get(item.variantId);
    if (!variant) throw new NotFoundError("Product variant");
    if (!variant.isActive || variant.product.status !== "ACTIVE") {
      throw new ConflictError(
        `${variant.product.name} (${variant.sku}) is not available for new orders.`,
      );
    }
    if (item.quantity <= 0) throw new ConflictError("Quantities must be at least 1.");
  }

  const orderDiscount = money(input.orderDiscount ?? 0);
  const shippingCharge = money(input.shippingCharge ?? 0);
  const packagingCharge = money(input.packagingCharge ?? 0);

  const pricedItems = input.items.map((item) => {
    const variant = variantById.get(item.variantId)!;
    const unitPrice = money(item.unitPrice || variant.price || variant.product.defaultPrice);
    if (unitPrice.isNegative()) throw new ConflictError("Unit price cannot be negative.");
    const lineDiscount = money(item.lineDiscount ?? 0);
    if (lineDiscount.isNegative()) throw new ConflictError("Line discount cannot be negative.");
    if (lineDiscount.greaterThan(mul(unitPrice, item.quantity))) {
      throw new ConflictError("Line discount cannot exceed the line value.");
    }
    return { ...item, unitPrice, lineDiscount, variant };
  });

  const totals = orderTotals({
    items: pricedItems,
    orderDiscount,
    shippingCharge,
    packagingCharge,
  });
  if (totals.total.isNegative()) throw new ConflictError("Order total cannot be negative.");
  if (orderDiscount.greaterThan(totals.subtotal)) {
    throw new ConflictError("Order discount cannot exceed the order subtotal.");
  }

  const codAmount = money(input.codAmount ?? totals.total.toString());

  return db.$transaction(async (tx) => {
    let customerId = input.customerId ?? null;
    if (customerId) {
      const customer = await tx.customer.findUnique({
        where: { id: customerId },
        select: { id: true },
      });
      if (!customer) throw new NotFoundError("Customer");
    } else {
      const existing = await tx.customer.findUnique({
        where: { primaryPhone: phone },
        select: { id: true },
      });
      customerId =
        existing?.id ??
        (
          await tx.customer.create({
            data: {
              name: input.customerName.trim(),
              primaryPhone: phone,
              altPhone: input.customerAltPhone ? normalizeBdPhone(input.customerAltPhone) : null,
              addresses: {
                create: {
                  label: "Delivery",
                  address: input.deliveryAddress.trim(),
                  area: input.deliveryArea ?? null,
                  city: input.deliveryCity ?? null,
                  isDefault: true,
                },
              },
            },
          })
        ).id;
    }

    const orderNumber = await nextFormattedNumber(tx, "orders", "TS");

    const order = await tx.order.create({
      data: {
        orderNumber,
        invoiceRef: orderNumber,
        storeId: input.storeId,
        customerId,
        channelId: input.channelId,
        status: input.status ?? "PENDING",
        placedAt: input.placedAt ?? new Date(),
        customerName: input.customerName.trim(),
        customerPhone: phone,
        customerAltPhone: input.customerAltPhone ? normalizeBdPhone(input.customerAltPhone) : null,
        deliveryAddress: input.deliveryAddress.trim(),
        deliveryArea: input.deliveryArea ?? null,
        deliveryCity: input.deliveryCity ?? null,
        subtotal: money(totals.subtotal),
        lineDiscountTotal: money(totals.lineDiscountTotal),
        orderDiscount,
        shippingCharge,
        packagingCharge,
        totalAmount: totals.total,
        codAmount,
        notes: input.notes ?? null,
        isExchange: input.isExchange ?? false,
        exchangeOfOrderId: input.exchangeOfOrderId ?? null,
        createdById: input.createdById,
        updatedById: input.createdById,
      },
    });

    for (const [index, item] of pricedItems.entries()) {
      const lineTotal = totals.lineTotals[index]!;
      const attributeSnapshot = item.variant.attributeValues.map((attribute) => ({
        name: attribute.attributeName,
        value: attribute.valueSnapshot,
      }));

      const orderItem = await tx.orderItem.create({
        data: {
          orderId: order.id,
          variantId: item.variantId,
          productName: item.variant.product.name,
          variantName: attributesText(
            item.variant.attributeValues.map((attribute) => ({
              attributeName: attribute.attributeName,
              value: attribute.valueSnapshot,
            })),
          ),
          sku: item.variant.sku,
          attributesSnapshot: attributeSnapshot,
          attributesText: item.variant.attributesText,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          lineDiscount: item.lineDiscount,
          lineTotal,
          unitCostSnapshot: D(item.variant.avgCost),
        },
      });

      await reserveStock(tx, {
        storeId: input.storeId,
        variantId: item.variantId,
        quantity: item.quantity,
        orderId: order.id,
        orderItemId: orderItem.id,
        createdById: input.createdById,
        productLabel: `Not enough stock for ${item.variant.product.name} (${item.variant.sku}).`,
      });
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: null,
        toStatus: order.status,
        note: "Order created",
        changedById: input.createdById,
      },
    });

    await writeAudit(tx, {
      actorId: input.createdById,
      action: "order.create",
      entityType: "Order",
      entityId: order.id,
      storeId: input.storeId,
      after: { orderNumber, total: totals.total.toString(), items: pricedItems.length },
    });

    return order;
  });
}

export async function confirmOrder(orderId: string, actorId: string) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, storeId: true },
    });
    if (!order) throw new NotFoundError("Order");
    const transitionError = bulkOrderTransitionError({
      currentStatus: order.status,
      targetStatus: "CONFIRMED",
    });
    if (transitionError) throw new ConflictError(transitionError);

    const updated = await tx.order.updateMany({
      where: { id: orderId, status: "PENDING" },
      data: { status: "CONFIRMED", updatedById: actorId },
    });
    if (updated.count !== 1)
      throw new ConflictError("Order status changed before it could be confirmed.");
    await tx.orderStatusHistory.create({
      data: {
        orderId,
        fromStatus: "PENDING",
        toStatus: "CONFIRMED",
        note: "Order confirmed",
        changedById: actorId,
      },
    });
    await writeAudit(tx, {
      actorId,
      action: "order.confirm",
      entityType: "Order",
      entityId: orderId,
      storeId: order.storeId,
      before: { status: "PENDING" },
      after: { status: "CONFIRMED" },
    });
  });
}

export async function cancelOrder(input: { orderId: string; actorId: string; reason: string }) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      select: { id: true, status: true, storeId: true, bookingStatus: true },
    });
    if (!order) throw new NotFoundError("Order");
    const transitionError = bulkOrderTransitionError({
      currentStatus: order.status,
      targetStatus: "CANCELLED",
      bookingStatus: order.bookingStatus,
    });
    if (transitionError) throw new ConflictError(transitionError);

    await releaseOrderReservations(tx, {
      orderId: input.orderId,
      createdById: input.actorId,
      note: "Reservation released on cancellation",
    });
    const updated = await tx.order.updateMany({
      where: { id: input.orderId, status: order.status, bookingStatus: order.bookingStatus },
      data: {
        status: "CANCELLED",
        cancelReason: input.reason,
        cancelledAt: new Date(),
        cancelledById: input.actorId,
        updatedById: input.actorId,
      },
    });
    if (updated.count !== 1)
      throw new ConflictError("Order changed before cancellation could be completed.");
    await tx.orderStatusHistory.create({
      data: {
        orderId: input.orderId,
        fromStatus: order.status,
        toStatus: "CANCELLED",
        note: input.reason,
        changedById: input.actorId,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "order.cancel",
      entityType: "Order",
      entityId: input.orderId,
      storeId: order.storeId,
      before: { status: order.status },
      after: { status: "CANCELLED", reason: input.reason },
    });
  });
}

/**
 * Physical dispatch. Full dispatch only: every line must still hold its
 * reservation and the courier booking must exist.
 */
export async function confirmDispatch(input: { orderId: string; actorId: string }) {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      storeId: true,
      bookedAt: true,
      courierConsignmentId: true,
      items: {
        select: { id: true, variantId: true, quantity: true, sku: true, dispatchedQty: true },
      },
      reservations: { select: { orderItemId: true, status: true, quantity: true } },
    },
  });
  if (!order) throw new NotFoundError("Order");
  if (order.status === "DISPATCHED") throw new ConflictError("This order is already dispatched.");
  if (order.status !== "READY_TO_DISPATCH") {
    throw new ConflictError(
      "Confirm dispatch is only possible for orders that are ready to dispatch.",
    );
  }
  if (!order.bookedAt || !order.courierConsignmentId) {
    throw new ConflictError("This order has no successful courier booking.");
  }

  const activeReservations = new Map(
    order.reservations
      .filter((reservation) => reservation.status === "ACTIVE")
      .map((reservation) => [reservation.orderItemId, reservation]),
  );
  for (const item of order.items) {
    const reservation = activeReservations.get(item.id);
    if (!reservation || reservation.quantity !== item.quantity) {
      throw new StockError(`Line ${item.sku} has no intact reservation; dispatch is blocked.`);
    }
  }

  return db.$transaction(async (tx) => {
    for (const item of order.items) {
      const unitCost = await variantUnitCost(item.variantId, tx);
      await dispatchReservedStock(tx, {
        storeId: order.storeId,
        variantId: item.variantId,
        quantity: item.quantity,
        orderId: order.id,
        orderItemId: item.id,
        unitCost,
        createdById: input.actorId,
      });
      await tx.orderItem.update({
        where: { id: item.id },
        data: { dispatchedQty: item.quantity },
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "DISPATCHED",
        dispatchedAt: new Date(),
        dispatchedById: input.actorId,
        updatedById: input.actorId,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: "DISPATCHED",
        note: "Physical handover to courier confirmed; stock moved to courier custody",
        changedById: input.actorId,
      },
    });

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "order.dispatch",
      entityType: "Order",
      entityId: order.id,
      storeId: order.storeId,
      after: { status: "DISPATCHED" },
    });
  });
}

export type DeliveryOutcomeLine = {
  orderItemId: string;
  delivered: number;
  returned: number;
  returnInProgress: number;
};

function deriveStatus(
  items: {
    quantity: number;
    dispatchedQty: number;
    deliveredQty: number;
    returnedQty: number;
    returnInProgressQty: number;
  }[],
): InternalOrderStatus {
  const dispatched = items.reduce((total, item) => total + item.dispatchedQty, 0);
  const delivered = items.reduce((total, item) => total + item.deliveredQty, 0);
  const returned = items.reduce((total, item) => total + item.returnedQty, 0);
  const inProgress = items.reduce((total, item) => total + item.returnInProgressQty, 0);
  const unresolved = dispatched - delivered - returned - inProgress;

  if (dispatched === 0) return "DISPATCHED";
  if (inProgress > 0) return "RETURN_IN_PROGRESS";
  if (unresolved > 0) return delivered > 0 ? "PARTIALLY_DELIVERED" : "DISPATCHED";
  if (delivered === dispatched) return "DELIVERED";
  if (delivered === 0 && returned === dispatched) return "RETURNED";
  if (delivered === 0) return "PARTIALLY_RETURNED";
  return "PARTIALLY_DELIVERED";
}

/**
 * Records delivery outcomes per line item. Quantities are additive and can never
 * exceed the dispatched quantity of the line.
 */
export async function recordDeliveryOutcomes(input: {
  orderId: string;
  actorId: string;
  lines: DeliveryOutcomeLine[];
  note?: string;
}) {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      status: true,
      storeId: true,
      bookingStatus: true,
      items: {
        select: {
          id: true,
          variantId: true,
          quantity: true,
          dispatchedQty: true,
          deliveredQty: true,
          returnedQty: true,
          returnInProgressQty: true,
          sku: true,
        },
      },
    },
  });
  if (!order) throw new NotFoundError("Order");
  if (
    ![
      "DISPATCHED",
      "PARTIALLY_DELIVERED",
      "DELIVERED",
      "RETURN_IN_PROGRESS",
      "PARTIALLY_RETURNED",
      "RETURNED",
    ].includes(order.status)
  ) {
    throw new ConflictError("Delivery outcomes can only be recorded for dispatched orders.");
  }

  const itemById = new Map(order.items.map((item) => [item.id, item]));
  const updates = input.lines
    .map((line) => ({
      ...line,
      item: itemById.get(line.orderItemId),
    }))
    .filter((line) => line.delivered + line.returned + line.returnInProgress > 0);

  if (updates.length === 0)
    throw new ConflictError("Enter at least one delivered, returned or returning quantity.");

  for (const line of updates) {
    const item = line.item;
    if (!item) throw new NotFoundError("Order line");
    if (line.delivered < 0 || line.returned < 0 || line.returnInProgress < 0) {
      throw new ConflictError("Quantities cannot be negative.");
    }
    const already = item.deliveredQty + item.returnedQty + item.returnInProgressQty;
    const incoming = line.delivered + line.returned + line.returnInProgress;
    if (already + incoming > item.dispatchedQty) {
      throw new ConflictError(
        `Line ${item.sku}: dispatched ${item.dispatchedQty}, already recorded ${already}, attempted ${incoming}.`,
      );
    }
  }

  return db.$transaction(async (tx) => {
    const event = await tx.deliveryEvent.create({
      data: {
        orderId: order.id,
        type: "DELIVERY_RECORDED",
        note: input.note ?? null,
        recordedById: input.actorId,
      },
    });

    for (const line of updates) {
      const item = line.item!;
      const increments: {
        type: "DELIVERED" | "RETURNED" | "RETURN_IN_PROGRESS";
        quantity: number;
      }[] = [];
      if (line.delivered > 0) increments.push({ type: "DELIVERED", quantity: line.delivered });
      if (line.returned > 0) increments.push({ type: "RETURNED", quantity: line.returned });
      if (line.returnInProgress > 0)
        increments.push({ type: "RETURN_IN_PROGRESS", quantity: line.returnInProgress });

      for (const increment of increments) {
        await tx.orderItemDeliveryOutcome.create({
          data: {
            orderItemId: item.id,
            deliveryEventId: event.id,
            type: increment.type,
            quantity: increment.quantity,
            note: input.note ?? null,
            recordedById: input.actorId,
          },
        });
      }

      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          deliveredQty: { increment: line.delivered },
          returnedQty: { increment: line.returned },
          returnInProgressQty: { increment: line.returnInProgress },
        },
      });

      // Only a parcel that is physically with the courier can move into "returning".
      if (line.returnInProgress > 0 && order.bookingStatus === "BOOKED") {
        await markReturnInProgress(tx, {
          storeId: order.storeId,
          variantId: item.variantId,
          quantity: line.returnInProgress,
          orderId: order.id,
          createdById: input.actorId,
        });
      }
    }

    const refreshed = await tx.orderItem.findMany({
      where: { orderId: order.id },
      select: {
        quantity: true,
        dispatchedQty: true,
        deliveredQty: true,
        returnedQty: true,
        returnInProgressQty: true,
      },
    });
    const nextStatus = deriveStatus(refreshed);

    // Remove return-in-progress bucket for lines now confirmed as returned and
    // handed to the returns workflow; the Returns module owns physical receipt.
    await tx.order.update({
      where: { id: order.id },
      data: { status: nextStatus, updatedById: input.actorId },
    });

    if (nextStatus !== order.status) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          note: "Delivery outcomes recorded",
          changedById: input.actorId,
        },
      });
    }

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "order.delivery_outcome",
      entityType: "Order",
      entityId: order.id,
      storeId: order.storeId,
      after: {
        status: nextStatus,
        lines: updates.map((line) => ({
          orderItemId: line.orderItemId,
          delivered: line.delivered,
          returned: line.returned,
          returnInProgress: line.returnInProgress,
        })),
      },
    });

    return { status: nextStatus, eventId: event.id };
  });
}

export type OrderListFilters = {
  storeId?: string;
  search?: string;
  status?: string;
  channelId?: string;
  courierStatus?: string;
  deliveryOutcome?: string;
  settlement?: string;
  from?: Date | null;
  to?: Date | null;
  page: number;
  pageSize: number;
  sort?: "newest" | "oldest" | "total_desc";
};

export function orderListWhere(filters: OrderListFilters): Prisma.OrderWhereInput {
  return {
    ...(filters.storeId ? { storeId: filters.storeId } : {}),
    ...(filters.status ? { status: filters.status as InternalOrderStatus } : {}),
    ...(filters.channelId ? { channelId: filters.channelId } : {}),
    ...(filters.courierStatus
      ? filters.courierStatus === "NOT_BOOKED"
        ? { bookingStatus: null }
        : { bookings: { some: { latestCourierStatus: filters.courierStatus } } }
      : {}),
    ...(filters.deliveryOutcome
      ? filters.deliveryOutcome === "PENDING"
        ? { status: { in: ["DISPATCHED", "PARTIALLY_DELIVERED"] } }
        : { status: filters.deliveryOutcome as InternalOrderStatus }
      : {}),
    ...(filters.settlement === "SETTLED"
      ? { settlementStatus: "CONFIRMED" }
      : filters.settlement === "UNSETTLED"
        ? { settlementStatus: { not: "CONFIRMED" } }
        : {}),
    ...(filters.from || filters.to
      ? {
          placedAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {}),
    ...(filters.search
      ? {
          OR: [
            { orderNumber: { contains: filters.search } },
            { customerName: { contains: filters.search } },
            { customerPhone: { contains: filters.search } },
            { courierConsignmentId: { contains: filters.search } },
            { courierTrackingCode: { contains: filters.search } },
            { items: { some: { sku: { contains: filters.search } } } },
          ],
        }
      : {}),
  };
}

export async function listOrders(filters: OrderListFilters) {
  const where = orderListWhere(filters);
  const orderBy: Prisma.OrderOrderByWithRelationInput[] =
    filters.sort === "oldest"
      ? [{ placedAt: "asc" }]
      : filters.sort === "total_desc"
        ? [{ totalAmount: "desc" }]
        : [{ placedAt: "desc" }];

  const [total, rows] = await Promise.all([
    db.order.count({ where }),
    db.order.findMany({
      where,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        orderNumber: true,
        placedAt: true,
        customerName: true,
        customerPhone: true,
        status: true,
        totalAmount: true,
        codAmount: true,
        bookingStatus: true,
        courierConsignmentId: true,
        courierTrackingCode: true,
        settlementStatus: true,
        settlementNetPayable: true,
        settlementBatchRef: true,
        settlementPaymentId: true,
        settlementDate: true,
        dispatchedAt: true,
        bookedAt: true,
        deliveryAddress: true,
        notes: true,
        items: {
          select: {
            id: true,
            quantity: true,
            sku: true,
            productName: true,
            variantName: true,
            unitPrice: true,
            dispatchedQty: true,
            deliveredQty: true,
            returnedQty: true,
            returnInProgressQty: true,
          },
        },
        store: { select: { name: true, code: true } },
        channel: { select: { name: true } },
        bookings: {
          select: {
            id: true,
            latestCourierStatus: true,
            latestStatusAt: true,
            trackingCode: true,
            trackingLink: true,
            consignmentId: true,
            lastSyncedAt: true,
            provider: { select: { name: true } },
            trackingEvents: {
              orderBy: { occurredAt: "desc" },
              take: 5,
              select: { id: true, status: true, message: true, occurredAt: true, source: true },
            },
          },
          take: 1,
        },
      },
    }),
  ]);

  return { rows, total };
}

export async function getOrderDetail(orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      invoiceRef: true,
      status: true,
      placedAt: true,
      customerName: true,
      customerPhone: true,
      customerAltPhone: true,
      deliveryAddress: true,
      deliveryArea: true,
      deliveryCity: true,
      subtotal: true,
      lineDiscountTotal: true,
      orderDiscount: true,
      shippingCharge: true,
      packagingCharge: true,
      totalAmount: true,
      codAmount: true,
      notes: true,
      cancelReason: true,
      isExchange: true,
      exchangeOfOrderId: true,
      bookingStatus: true,
      bookedAt: true,
      courierConsignmentId: true,
      courierTrackingCode: true,
      dispatchedAt: true,
      settlementPaymentId: true,
      settlementCollected: true,
      settlementCourierCharge: true,
      settlementReturnCharge: true,
      settlementOtherDeduction: true,
      settlementNetPayable: true,
      settlementDate: true,
      settlementStatus: true,
      settlementUpdatedAt: true,
      settlementBatchRef: true,
      createdAt: true,
      store: { select: { id: true, name: true, code: true } },
      channel: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true, primaryPhone: true } },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          sku: true,
          productName: true,
          variantName: true,
          attributesText: true,
          attributesSnapshot: true,
          unitPrice: true,
          quantity: true,
          lineDiscount: true,
          lineTotal: true,
          dispatchedQty: true,
          deliveredQty: true,
          returnedQty: true,
          returnInProgressQty: true,
          unitCostSnapshot: true,
          variant: { select: { id: true, sku: true, imageUrl: true, productId: true } },
          outcomes: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              type: true,
              quantity: true,
              createdAt: true,
              note: true,
              deliveryEvent: { select: { id: true, recordedById: true } },
            },
          },
        },
      },
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          note: true,
          createdAt: true,
          changedById: true,
        },
      },
      notesHistory: {
        orderBy: { createdAt: "desc" },
        select: { id: true, note: true, createdAt: true },
      },
      bookings: {
        orderBy: { bookedAt: "desc" },
        select: {
          id: true,
          consignmentId: true,
          trackingCode: true,
          trackingLink: true,
          status: true,
          latestCourierStatus: true,
          latestStatusAt: true,
          lastSyncedAt: true,
          bookedAt: true,
          provider: { select: { name: true, code: true } },
          trackingEvents: {
            orderBy: { occurredAt: "desc" },
            take: 15,
            select: { id: true, status: true, message: true, occurredAt: true, source: true },
          },
        },
      },
      bookingAttempts: {
        orderBy: { requestSentAt: "desc" },
        take: 5,
        select: {
          id: true,
          attemptNumber: true,
          result: true,
          responseStatus: true,
          errorMessage: true,
          requestSentAt: true,
        },
      },
      returns: {
        orderBy: { requestedAt: "desc" },
        select: {
          id: true,
          returnNumber: true,
          status: true,
          requestedAt: true,
          receivedAt: true,
          inspectedAt: true,
          reason: true,
          items: {
            select: {
              id: true,
              quantity: true,
              acceptedQty: true,
              rejectedQty: true,
              variant: { select: { sku: true } },
            },
          },
        },
      },
      settlementAllocations: {
        orderBy: { confirmedAt: "desc" },
        select: {
          id: true,
          paymentBatchRef: true,
          collectedAmount: true,
          courierCharge: true,
          returnCharge: true,
          otherDeduction: true,
          netPayable: true,
          settlementDate: true,
          confirmedAt: true,
        },
      },
    },
  });
  if (!order) throw new NotFoundError("Order");
  return order;
}

export async function assertOrderInStore(orderId: string, storeId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, storeId: true, status: true },
  });
  if (!order) throw new NotFoundError("Order");
  if (order.storeId !== storeId) throw new ForbiddenError("That order belongs to another store.");
  return order;
}

export function lineOutcomeRemaining(item: {
  dispatchedQty: number;
  deliveredQty: number;
  returnedQty: number;
  returnInProgressQty: number;
}): number {
  if (item.dispatchedQty === 0) return 0;
  return Math.max(
    0,
    item.dispatchedQty - item.deliveredQty - item.returnedQty - item.returnInProgressQty,
  );
}
