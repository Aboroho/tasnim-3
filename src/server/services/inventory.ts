import "server-only";

import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { InventoryMovementType } from "@/generated/prisma/enums";
import { db, type DbClient } from "@/server/db";
import { StockError } from "@/server/errors";
import { cost, D, weightedAverageCost } from "@/lib/money";

type BalanceDelta = {
  onHand?: number;
  reserved?: number;
  courierCustody?: number;
  transferInTransit?: number;
  returnInProgress?: number;
  damaged?: number;
};

export type BalanceSnapshot = {
  storeId: string;
  variantId: string;
  onHand: number;
  reserved: number;
  courierCustody: number;
  transferInTransit: number;
  returnInProgress: number;
  damaged: number;
  available: number;
};

function int(value: number | undefined): number {
  return Math.trunc(value ?? 0);
}

/**
 * Upserts the balance row and applies guarded deltas in a single statement.
 *
 * The WHERE clause enforces, in the database, that no bucket can go negative and
 * that available stock (onHand - reserved) never drops below zero. A concurrent
 * request that loses the race updates zero rows and gets a StockError instead of
 * overselling.
 */
export async function applyBalanceDelta(
  tx: DbClient,
  input: { storeId: string; variantId: string; delta: BalanceDelta; label?: string },
): Promise<BalanceSnapshot> {
  const { storeId, variantId, delta } = input;

  await tx.$executeRaw`
    INSERT INTO \`InventoryBalance\`
      (\`id\`, \`storeId\`, \`variantId\`, \`onHand\`, \`reserved\`, \`courierCustody\`, \`transferInTransit\`, \`returnInProgress\`, \`damaged\`, \`version\`, \`updatedAt\`)
    VALUES
      (${randomUUID()}, ${storeId}, ${variantId}, 0, 0, 0, 0, 0, 0, 0, NOW(3))
    ON DUPLICATE KEY UPDATE \`id\` = \`id\`
  `;

  const onHand = int(delta.onHand);
  const reserved = int(delta.reserved);
  const courierCustody = int(delta.courierCustody);
  const transferInTransit = int(delta.transferInTransit);
  const returnInProgress = int(delta.returnInProgress);
  const damaged = int(delta.damaged);

  const affected = await tx.$executeRaw`
    UPDATE \`InventoryBalance\`
    SET \`onHand\` = \`onHand\` + ${onHand},
        \`reserved\` = \`reserved\` + ${reserved},
        \`courierCustody\` = \`courierCustody\` + ${courierCustody},
        \`transferInTransit\` = \`transferInTransit\` + ${transferInTransit},
        \`returnInProgress\` = \`returnInProgress\` + ${returnInProgress},
        \`damaged\` = \`damaged\` + ${damaged},
        \`version\` = \`version\` + 1,
        \`updatedAt\` = NOW(3)
    WHERE \`storeId\` = ${storeId} AND \`variantId\` = ${variantId}
      AND (\`onHand\` + ${onHand}) >= 0
      AND (\`reserved\` + ${reserved}) >= 0
      AND (\`courierCustody\` + ${courierCustody}) >= 0
      AND (\`transferInTransit\` + ${transferInTransit}) >= 0
      AND (\`returnInProgress\` + ${returnInProgress}) >= 0
      AND (\`damaged\` + ${damaged}) >= 0
      AND ((\`onHand\` + ${onHand}) - (\`reserved\` + ${reserved})) >= 0
  `;

  const rows = await tx.$queryRaw<
    Array<{
      onHand: number;
      reserved: number;
      courierCustody: number;
      transferInTransit: number;
      returnInProgress: number;
      damaged: number;
    }>
  >`
    SELECT \`onHand\`, \`reserved\`, \`courierCustody\`, \`transferInTransit\`, \`returnInProgress\`, \`damaged\`
    FROM \`InventoryBalance\`
    WHERE \`storeId\` = ${storeId} AND \`variantId\` = ${variantId}
  `;

  const row = rows[0];
  if (!row) throw new StockError("Inventory balance could not be loaded.");

  if (affected === 0) {
    const available = Number(row.onHand) - Number(row.reserved);
    throw new StockError(
      input.label ??
        `Not enough available stock (available: ${available}, requested: ${onHand + Math.abs(reserved)}).`,
    );
  }

  return {
    storeId,
    variantId,
    onHand: Number(row.onHand),
    reserved: Number(row.reserved),
    courierCustody: Number(row.courierCustody),
    transferInTransit: Number(row.transferInTransit),
    returnInProgress: Number(row.returnInProgress),
    damaged: Number(row.damaged),
    available: Number(row.onHand) - Number(row.reserved),
  };
}

export async function recordMovement(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    type: InventoryMovementType | keyof typeof InventoryMovementType;
    quantity: number;
    delta: BalanceDelta;
    balance: BalanceSnapshot;
    unitCost?: Prisma.Decimal | null;
    referenceType: string;
    referenceId?: string | null;
    note?: string | null;
    createdById?: string | null;
  },
): Promise<void> {
  await tx.inventoryMovement.create({
    data: {
      storeId: input.storeId,
      variantId: input.variantId,
      type: input.type,
      quantity: Math.abs(input.quantity),
      onHandDelta: int(input.delta.onHand),
      reservedDelta: int(input.delta.reserved),
      courierCustodyDelta: int(input.delta.courierCustody),
      transferTransitDelta: int(input.delta.transferInTransit),
      returnInProgressDelta: int(input.delta.returnInProgress),
      damagedDelta: int(input.delta.damaged),
      onHandAfter: input.balance.onHand,
      reservedAfter: input.balance.reserved,
      unitCost: input.unitCost ?? null,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      note: input.note ?? null,
      createdById: input.createdById ?? null,
    },
  });
}

/** Reserves stock for an order line. Available stock drops immediately. */
export async function reserveStock(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    quantity: number;
    orderId: string;
    orderItemId: string;
    createdById?: string | null;
    productLabel?: string;
    type?: "SALE_RESERVE" | "INITIAL_STOCK";
  },
): Promise<void> {
  if (input.quantity <= 0) return;
  const delta: BalanceDelta = { reserved: input.quantity };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    delta,
    label: input.productLabel
      ? `Not enough available stock for ${input.productLabel}.`
      : undefined,
  });

  await recordMovement(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    type: input.type ?? "SALE_RESERVE",
    quantity: input.quantity,
    delta,
    balance,
    referenceType: "ORDER",
    referenceId: input.orderId,
    note: "Stock reserved for order",
    createdById: input.createdById ?? null,
  });

  await tx.stockReservation.create({
    data: {
      storeId: input.storeId,
      variantId: input.variantId,
      orderId: input.orderId,
      orderItemId: input.orderItemId,
      quantity: input.quantity,
      status: "ACTIVE",
      createdById: input.createdById ?? null,
    },
  });
}

/** Releases every active reservation on an order (cancellation). */
export async function releaseOrderReservations(
  tx: DbClient,
  input: { orderId: string; createdById?: string | null; note?: string },
): Promise<void> {
  const reservations = await tx.stockReservation.findMany({
    where: { orderId: input.orderId, status: "ACTIVE" },
  });

  for (const reservation of reservations) {
    const delta: BalanceDelta = { reserved: -reservation.quantity };
    const balance = await applyBalanceDelta(tx, {
      storeId: reservation.storeId,
      variantId: reservation.variantId,
      delta,
    });
    await recordMovement(tx, {
      storeId: reservation.storeId,
      variantId: reservation.variantId,
      type: "SALE_RELEASE",
      quantity: reservation.quantity,
      delta,
      balance,
      referenceType: "ORDER",
      referenceId: reservation.orderId,
      note: input.note ?? "Reservation released on cancellation",
      createdById: input.createdById ?? null,
    });
    await tx.stockReservation.update({
      where: { id: reservation.id },
      data: { status: "RELEASED", releasedAt: new Date() },
    });
  }
}

/**
 * Physical dispatch: consumes the reservation, removes physical stock from the
 * store and moves it into courier custody. Called only after staff confirm handover.
 */
export async function dispatchReservedStock(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    quantity: number;
    orderId: string;
    orderItemId: string;
    unitCost: Prisma.Decimal;
    createdById?: string | null;
  },
): Promise<void> {
  const reservation = await tx.stockReservation.findUnique({ where: { orderItemId: input.orderItemId } });
  if (!reservation || reservation.status !== "ACTIVE") {
    throw new StockError("This order line has no active stock reservation to dispatch.");
  }
  if (reservation.quantity !== input.quantity) {
    throw new StockError("Reservation quantity does not match the dispatched quantity.");
  }

  const delta: BalanceDelta = {
    reserved: -input.quantity,
    onHand: -input.quantity,
    courierCustody: input.quantity,
  };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    delta,
  });

  await recordMovement(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    type: "SALE_DISPATCH",
    quantity: input.quantity,
    delta,
    balance,
    unitCost: input.unitCost,
    referenceType: "ORDER",
    referenceId: input.orderId,
    note: "Physically dispatched to courier",
    createdById: input.createdById ?? null,
  });

  await tx.stockReservation.update({
    where: { id: reservation.id },
    data: { status: "CONSUMED", consumedAt: new Date() },
  });
}

/**
 * Receives purchased stock and updates the business-wide weighted average cost.
 * The variant row is locked so concurrent receipts cannot corrupt the WAC.
 */
export async function receiveStock(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    quantity: number;
    unitLandedCost: Prisma.Decimal;
    referenceType: string;
    referenceId: string;
    note?: string;
    createdById?: string | null;
    updateWeightedAverage?: boolean;
  },
): Promise<{ avgCost: Prisma.Decimal }> {
  const locked = await tx.$queryRaw<Array<{ id: string; avgCost: Prisma.Decimal }>>`
    SELECT \`id\`, \`avgCost\` FROM \`ProductVariant\` WHERE \`id\` = ${input.variantId} FOR UPDATE
  `;
  const variant = locked[0];
  if (!variant) throw new StockError("Variant not found while receiving stock.");

  const delta: BalanceDelta = { onHand: input.quantity };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    delta,
  });

  let avgCost = cost(variant.avgCost);
  if (input.updateWeightedAverage !== false) {
    const currentQtyRows = await tx.$queryRaw<Array<{ qty: Prisma.Decimal | null }>>`
      SELECT COALESCE(SUM(\`onHand\`), 0) AS qty FROM \`InventoryBalance\` WHERE \`variantId\` = ${input.variantId}
    `;
    const businessQty = Number(currentQtyRows[0]?.qty ?? 0);
    avgCost = weightedAverageCost({
      currentQty: businessQty - input.quantity,
      currentAvgCost: variant.avgCost,
      incomingQty: input.quantity,
      incomingUnitCost: input.unitLandedCost,
    });
    await tx.productVariant.update({ where: { id: input.variantId }, data: { avgCost } });
  }

  await recordMovement(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    type: "PURCHASE_RECEIPT",
    quantity: input.quantity,
    delta,
    balance,
    unitCost: input.unitLandedCost,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    note: input.note ?? "Stock received",
    createdById: input.createdById ?? null,
  });

  return { avgCost };
}

export async function adjustStock(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    quantityDelta: number;
    reason: string;
    note?: string;
    createdById?: string | null;
    unitCost?: Prisma.Decimal;
  },
): Promise<BalanceSnapshot> {
  const delta: BalanceDelta = { onHand: input.quantityDelta };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    delta,
    label: "Adjustment would push stock below zero or below the reserved quantity.",
  });

  await recordMovement(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    type: "ADJUSTMENT",
    quantity: Math.abs(input.quantityDelta),
    delta,
    balance,
    unitCost: input.unitCost ?? null,
    referenceType: "ADJUSTMENT",
    referenceId: null,
    note: `${input.reason}${input.note ? ` — ${input.note}` : ""}`,
    createdById: input.createdById ?? null,
  });

  await tx.stockAdjustment.create({
    data: {
      storeId: input.storeId,
      variantId: input.variantId,
      type: input.quantityDelta >= 0 ? "INCREASE" : "DECREASE",
      quantity: Math.abs(input.quantityDelta),
      reason: input.reason,
      note: input.note ?? null,
      balanceAfter: balance.onHand,
      createdById: input.createdById ?? null,
    },
  });

  return balance;
}

export async function markReturnInProgress(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    quantity: number;
    orderId: string;
    createdById?: string | null;
  },
): Promise<void> {
  // The parcel is with the courier on its way back: custody drops, in-progress rises.
  const delta: BalanceDelta = { courierCustody: -input.quantity, returnInProgress: input.quantity };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    delta,
  });
  await recordMovement(tx, {
    storeId: input.storeId,
    variantId: input.variantId,
    type: "RETURN_IN_PROGRESS",
    quantity: input.quantity,
    delta,
    balance,
    referenceType: "ORDER",
    referenceId: input.orderId,
    note: "Courier is returning the parcel",
    createdById: input.createdById ?? null,
  });
}

/**
 * Physical receipt of returned goods. Accepted units return to sellable stock;
 * rejected/damaged units stay unsellable in the damaged bucket.
 */
export async function receiveReturnedStock(
  tx: DbClient,
  input: {
    storeId: string;
    variantId: string;
    acceptedQty: number;
    rejectedQty: number;
    /** Where the goods physically come back from. */
    origin: "COURIER_CUSTODY" | "RETURN_IN_PROGRESS" | "NONE";
    orderId: string;
    returnId: string;
    createdById?: string | null;
  },
): Promise<void> {
  const total = input.acceptedQty + input.rejectedQty;
  if (total <= 0) return;

  // The bucket the goods return from is reduced first.
  if (input.origin !== "NONE") {
    const reduction: BalanceDelta =
      input.origin === "COURIER_CUSTODY" ? { courierCustody: -total } : { returnInProgress: -total };
    await applyBalanceDelta(tx, {
      storeId: input.storeId,
      variantId: input.variantId,
      delta: reduction,
    });
  }

  if (input.acceptedQty > 0) {
    const acceptDelta: BalanceDelta = { onHand: input.acceptedQty };
    const balance = await applyBalanceDelta(tx, {
      storeId: input.storeId,
      variantId: input.variantId,
      delta: acceptDelta,
    });
    await recordMovement(tx, {
      storeId: input.storeId,
      variantId: input.variantId,
      type: "RETURN_RECEIPT",
      quantity: input.acceptedQty,
      delta: acceptDelta,
      balance,
      referenceType: "RETURN",
      referenceId: input.returnId,
      note: "Returned goods received and accepted",
      createdById: input.createdById ?? null,
    });
  }

  if (input.rejectedQty > 0) {
    const rejectDelta: BalanceDelta = { damaged: input.rejectedQty };
    const balance = await applyBalanceDelta(tx, {
      storeId: input.storeId,
      variantId: input.variantId,
      delta: rejectDelta,
    });
    await recordMovement(tx, {
      storeId: input.storeId,
      variantId: input.variantId,
      type: "RETURN_REJECT",
      quantity: input.rejectedQty,
      delta: rejectDelta,
      balance,
      referenceType: "RETURN",
      referenceId: input.returnId,
      note: "Returned goods rejected / damaged — unsellable",
      createdById: input.createdById ?? null,
    });
  }

}

export async function transferOut(
  tx: DbClient,
  input: {
    fromStoreId: string;
    variantId: string;
    quantity: number;
    transferId: string;
    createdById?: string | null;
  },
): Promise<void> {
  const delta: BalanceDelta = { onHand: -input.quantity, transferInTransit: input.quantity };
  const balance = await applyBalanceDelta(tx, {
    storeId: input.fromStoreId,
    variantId: input.variantId,
    delta,
    label: "Not enough available stock to transfer.",
  });
  await recordMovement(tx, {
    storeId: input.fromStoreId,
    variantId: input.variantId,
    type: "TRANSFER_OUT",
    quantity: input.quantity,
    delta,
    balance,
    referenceType: "TRANSFER",
    referenceId: input.transferId,
    note: "Transfer dispatched from store",
    createdById: input.createdById ?? null,
  });
}

export async function transferIn(
  tx: DbClient,
  input: {
    fromStoreId: string;
    toStoreId: string;
    variantId: string;
    quantity: number;
    transferId: string;
    createdById?: string | null;
  },
): Promise<void> {
  const sourceDelta: BalanceDelta = { transferInTransit: -input.quantity };
  const sourceBalance = await applyBalanceDelta(tx, {
    storeId: input.fromStoreId,
    variantId: input.variantId,
    delta: sourceDelta,
  });
  await recordMovement(tx, {
    storeId: input.fromStoreId,
    variantId: input.variantId,
    type: "TRANSFER_IN",
    quantity: input.quantity,
    delta: sourceDelta,
    balance: sourceBalance,
    referenceType: "TRANSFER",
    referenceId: input.transferId,
    note: "Transfer received by destination store (leaves transit)",
    createdById: input.createdById ?? null,
  });

  const destDelta: BalanceDelta = { onHand: input.quantity };
  const destBalance = await applyBalanceDelta(tx, {
    storeId: input.toStoreId,
    variantId: input.variantId,
    delta: destDelta,
  });
  await recordMovement(tx, {
    storeId: input.toStoreId,
    variantId: input.variantId,
    type: "TRANSFER_IN",
    quantity: input.quantity,
    delta: destDelta,
    balance: destBalance,
    referenceType: "TRANSFER",
    referenceId: input.transferId,
    note: "Transfer received into store",
    createdById: input.createdById ?? null,
  });
}

export async function getBalance(
  storeId: string,
  variantId: string,
  client: DbClient = db,
): Promise<BalanceSnapshot | null> {
  const row = await client.inventoryBalance.findUnique({
    where: { storeId_variantId: { storeId, variantId } },
  });
  if (!row) return null;
  return {
    storeId: row.storeId,
    variantId: row.variantId,
    onHand: row.onHand,
    reserved: row.reserved,
    courierCustody: row.courierCustody,
    transferInTransit: row.transferInTransit,
    returnInProgress: row.returnInProgress,
    damaged: row.damaged,
    available: row.onHand - row.reserved,
  };
}

export async function availableQty(storeId: string, variantId: string): Promise<number> {
  const balance = await getBalance(storeId, variantId);
  return balance?.available ?? 0;
}

export async function businessWideOnHand(variantId: string, client: DbClient = db): Promise<number> {
  const result = await client.inventoryBalance.aggregate({
    where: { variantId },
    _sum: { onHand: true, reserved: true },
  });
  return result._sum.onHand ?? 0;
}

export async function variantUnitCost(variantId: string, client: DbClient = db): Promise<Prisma.Decimal> {
  const variant = await client.productVariant.findUnique({
    where: { id: variantId },
    select: { avgCost: true },
  });
  return cost(variant?.avgCost ?? 0);
}

export function stockStateLabel(balance: { onHand: number; reserved: number } | null | undefined): string {
  if (!balance) return "No stock record";
  const available = balance.onHand - balance.reserved;
  if (available <= 0) return "Out of stock";
  return `${available} available`;
}

export const stockHelpers = { D };
