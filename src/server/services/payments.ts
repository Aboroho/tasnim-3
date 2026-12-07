import "server-only";

import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { D, money } from "@/lib/money";
import { writeAudit } from "@/server/services/audit";
import { fetchPayment } from "@/server/integrations/steadfast/client";
import { extractSettlementLines, paymentSummary } from "@/server/integrations/steadfast/mapper";
import { getActiveProvider } from "@/server/services/courier";

export type FetchPaymentResult = {
  paymentDbId: string;
  paymentId: string;
  created: boolean;
  unchanged: boolean;
  lineCount: number;
  matched: number;
  unmatched: number;
  duplicates: number;
  conflicts: number;
};

/**
 * Fetches one payout from Steadfast, stores the raw snapshot and normalises its
 * per-parcel settlement lines. Re-fetching the same payment id is idempotent:
 * identical payloads do nothing, changed payloads are stored as a new revision
 * and require a fresh confirmation.
 */
export async function fetchPaymentSettlement(input: {
  paymentId: string;
  actorId: string;
}): Promise<FetchPaymentResult> {
  const paymentId = input.paymentId.trim();
  if (!paymentId) throw new ConflictError("Enter a Steadfast payment ID.");
  if (!/^[A-Za-z0-9-]{2,40}$/.test(paymentId)) {
    throw new ConflictError("That payment ID does not look valid (letters, digits and dashes only).");
  }

  const provider = await getActiveProvider();
  const result = await fetchPayment(paymentId);
  if (!result.ok || !result.body) {
    throw new ConflictError(`Steadfast returned HTTP ${result.httpStatus} for payment ${paymentId}.`);
  }

  const rawJson = result.body as unknown as Prisma.InputJsonValue;
  const contentHash = createHash("sha256").update(result.raw).digest("hex");
  const summary = paymentSummary(result.body.payment);
  const lines = extractSettlementLines(result.body);

  const existing = await db.payment.findUnique({
    where: { providerId_paymentId: { providerId: provider.id, paymentId } },
    select: {
      id: true,
      status: true,
      snapshots: { orderBy: { fetchedAt: "desc" }, take: 1, select: { contentHash: true } },
    },
  });

  if (existing && existing.snapshots[0]?.contentHash === contentHash && existing.status === "CONFIRMED") {
    return {
      paymentDbId: existing.id,
      paymentId,
      created: false,
      unchanged: true,
      lineCount: lines.length,
      matched: 0,
      unmatched: 0,
      duplicates: 0,
      conflicts: 0,
    };
  }

  return db.$transaction(async (tx) => {
    const payment = existing
      ? await tx.payment.update({
          where: { id: existing.id },
          data: {
            method: summary.method,
            amount: money(summary.amount),
            courierCharges: money(summary.courierCharges),
            total: money(summary.total),
            statusLabel: summary.statusLabel,
            providerCreatedAt: summary.createdAt,
            providerReadyAt: summary.readyAt,
            providerPaidAt: summary.paidAt,
            fetchedAt: new Date(),
            fetchedById: input.actorId,
            // A changed payload after confirmation goes back to review.
            status: existing.status === "CONFIRMED" ? "REVIEWED" : existing.status,
            reviewedAt: null,
            reviewedById: null,
          },
        })
      : await tx.payment.create({
          data: {
            providerId: provider.id,
            paymentId,
            method: summary.method,
            amount: money(summary.amount),
            courierCharges: money(summary.courierCharges),
            total: money(summary.total),
            statusLabel: summary.statusLabel,
            providerCreatedAt: summary.createdAt,
            providerReadyAt: summary.readyAt,
            providerPaidAt: summary.paidAt,
            status: "DRAFT",
            fetchedById: input.actorId,
          },
        });

    const snapshot = await tx.paymentSettlementSnapshot.create({
      data: {
        paymentDbId: payment.id,
        rawJson,
        contentHash,
        httpStatus: result.httpStatus,
        fetchedById: input.actorId,
      },
    });

    // Unconfirmed lines are replaced by the new revision; confirmed allocations never are.
    await tx.paymentSettlementLine.deleteMany({
      where: { paymentDbId: payment.id, allocation: { is: null } },
    });

    let matched = 0;
    let unmatched = 0;
    let duplicates = 0;
    let conflicts = 0;
    const seenOrderIds = new Set<string>();

    for (const line of lines) {
      const order = await tx.order.findFirst({
        where: {
          OR: [
            { orderNumber: line.invoice },
            { invoiceRef: line.invoice },
            ...(line.consignmentId ? [{ courierConsignmentId: line.consignmentId }] : []),
          ],
        },
        select: { id: true, codAmount: true, settlementPaymentId: true, storeId: true },
      });

      let matchStatus: "MATCHED" | "UNMATCHED" | "DUPLICATE" | "CONFLICT" = "UNMATCHED";
      let matchNote: string | null = null;

      if (!order) {
        matchNote = "No internal order uses this invoice number.";
      } else if (seenOrderIds.has(order.id)) {
        matchStatus = "DUPLICATE";
        matchNote = "This order appears more than once in the same payment.";
      } else if (D(line.netPayable).isNegative()) {
        matchStatus = "CONFLICT";
        matchNote = "Net payable is negative — review with the courier before confirming.";
      } else if (order.settlementPaymentId && order.settlementPaymentId !== paymentId) {
        // A second batch must never silently re-settle an order: a human has to
        // match it by hand, and that override is audited.
        matchStatus = "CONFLICT";
        matchNote = `This order was already settled in payment ${order.settlementPaymentId}. Match it manually if the courier really paid twice.`;
      } else {
        const alreadyAllocated = await tx.paymentSettlementAllocation.findUnique({
          where: { orderId_paymentDbId: { orderId: order.id, paymentDbId: payment.id } },
          select: { id: true },
        });
        if (alreadyAllocated) {
          matchStatus = "DUPLICATE";
          matchNote = "This order is already allocated in this payment.";
        } else {
          matchStatus = "MATCHED";
        }
      }

      if (order) seenOrderIds.add(order.id);
      if (matchStatus === "MATCHED") matched += 1;
      else if (matchStatus === "UNMATCHED") unmatched += 1;
      else if (matchStatus === "DUPLICATE") duplicates += 1;
      else conflicts += 1;

      await tx.paymentSettlementLine.create({
        data: {
          paymentDbId: payment.id,
          snapshotId: snapshot.id,
          invoice: line.invoice,
          consignmentId: line.consignmentId,
          trackingCode: line.trackingCode,
          collectedAmount: money(line.collectedAmount),
          courierCharge: money(line.courierCharge),
          returnCharge: money(line.returnCharge),
          otherDeduction: money(line.otherDeduction),
          netPayable: money(line.netPayable),
          matchStatus,
          matchNote,
          orderId: order?.id ?? null,
          rawLine: line.raw as unknown as Prisma.InputJsonValue,
        },
      });
    }

    await writeAudit(tx, {
      actorId: input.actorId,
      action: existing ? "payment.refetch" : "payment.fetch",
      entityType: "Payment",
      entityId: payment.id,
      metadata: { paymentId, lineCount: lines.length, matched, unmatched, duplicates, conflicts },
    });

    return {
      paymentDbId: payment.id,
      paymentId,
      created: !existing,
      unchanged: false,
      lineCount: lines.length,
      matched,
      unmatched,
      duplicates,
      conflicts,
    };
  });
}

export async function getPaymentForReview(paymentDbId: string) {
  const payment = await db.payment.findUnique({
    where: { id: paymentDbId },
    select: {
      id: true,
      paymentId: true,
      method: true,
      amount: true,
      courierCharges: true,
      total: true,
      statusLabel: true,
      status: true,
      providerCreatedAt: true,
      providerReadyAt: true,
      providerPaidAt: true,
      fetchedAt: true,
      confirmedAt: true,
      notes: true,
      provider: { select: { name: true, code: true } },
      snapshots: {
        orderBy: { fetchedAt: "desc" },
        take: 3,
        select: { id: true, fetchedAt: true, httpStatus: true, contentHash: true },
      },
      lines: {
        orderBy: { invoice: "asc" },
        select: {
          id: true,
          invoice: true,
          consignmentId: true,
          trackingCode: true,
          collectedAmount: true,
          courierCharge: true,
          returnCharge: true,
          otherDeduction: true,
          netPayable: true,
          matchStatus: true,
          matchNote: true,
          orderId: true,
          allocation: { select: { id: true, confirmedAt: true, netPayable: true } },
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              codAmount: true,
              totalAmount: true,
              customerName: true,
              store: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  if (!payment) throw new NotFoundError("Payment");
  return payment;
}

export async function listPayments(filters: { status?: string; page: number; pageSize: number; search?: string }) {
  const where: Prisma.PaymentWhereInput = {
    ...(filters.status ? { status: filters.status as Prisma.PaymentWhereInput["status"] } : {}),
    ...(filters.search ? { paymentId: { contains: filters.search } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({
      where,
      orderBy: [{ fetchedAt: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        paymentId: true,
        amount: true,
        courierCharges: true,
        total: true,
        status: true,
        statusLabel: true,
        providerPaidAt: true,
        fetchedAt: true,
        confirmedAt: true,
        _count: { select: { lines: true, allocations: true } },
      },
    }),
  ]);
  return { rows, total };
}

export async function manuallyMatchLine(input: {
  lineId: string;
  orderId: string;
  actorId: string;
}) {
  const line = await db.paymentSettlementLine.findUnique({
    where: { id: input.lineId },
    select: {
      id: true,
      paymentDbId: true,
      invoice: true,
      matchStatus: true,
      allocation: { select: { id: true } },
      payment: { select: { status: true, paymentId: true } },
    },
  });
  if (!line) throw new NotFoundError("Settlement line");
  if (line.payment.status === "VOID") throw new ConflictError("A voided payment cannot be edited.");
  if (line.allocation) {
    throw new ConflictError("This line is already allocated to an order and cannot be re-matched.");
  }
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: { id: true, orderNumber: true },
  });
  if (!order) throw new NotFoundError("Order");

  const allocatedHere = await db.paymentSettlementAllocation.findUnique({
    where: { orderId_paymentDbId: { orderId: order.id, paymentDbId: line.paymentDbId } },
    select: { id: true },
  });
  if (allocatedHere) {
    throw new ConflictError(`${order.orderNumber} is already settled inside payment ${line.payment.paymentId}.`);
  }
  const otherLine = await db.paymentSettlementLine.findFirst({
    where: {
      paymentDbId: line.paymentDbId,
      orderId: order.id,
      matchStatus: "MATCHED",
      id: { not: line.id },
    },
    select: { invoice: true },
  });
  if (otherLine) {
    throw new ConflictError(
      `Invoice ${otherLine.invoice} in this payment is already matched to ${order.orderNumber}.`,
    );
  }

  return db.$transaction(async (tx) => {
    await tx.paymentSettlementLine.update({
      where: { id: line.id },
      data: {
        orderId: order.id,
        matchStatus: "MATCHED",
        matchNote: `Manually matched to ${order.orderNumber} by staff.`,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "payment.manual_match",
      entityType: "PaymentSettlementLine",
      entityId: line.id,
      after: { orderId: order.id, invoice: line.invoice },
    });
  });
}

/**
 * Marks a line that must not settle any internal order (for example a courier
 * fee line, or a payment for an order that never reached the shop) so the batch
 * can still be confirmed. Allocated lines are immutable and cannot be excluded.
 */
export async function excludeSettlementLine(input: { lineId: string; actorId: string; note?: string }) {
  const line = await db.paymentSettlementLine.findUnique({
    where: { id: input.lineId },
    select: { id: true, paymentDbId: true, invoice: true, allocation: { select: { id: true } } },
  });
  if (!line) throw new NotFoundError("Settlement line");
  if (line.allocation) {
    throw new ConflictError("This line is already allocated to an order and cannot be excluded.");
  }

  return db.$transaction(async (tx) => {
    await tx.paymentSettlementLine.update({
      where: { id: line.id },
      data: {
        matchStatus: "EXCLUDED",
        matchNote: input.note?.trim() || "Excluded from settlement — no internal order is paid by this line.",
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "payment.exclude_line",
      entityType: "PaymentSettlementLine",
      entityId: line.id,
      after: { invoice: line.invoice, note: input.note ?? null },
    });
  });
}

/**
 * Confirms a reviewed settlement. Order-level summary fields always hold the
 * latest confirmed allocation; every earlier batch and allocation is preserved.
 */
export async function confirmPaymentSettlement(input: { paymentDbId: string; actorId: string }) {
  const payment = await db.payment.findUnique({
    where: { id: input.paymentDbId },
    select: {
      id: true,
      paymentId: true,
      status: true,
      lines: {
        select: {
          id: true,
          orderId: true,
          invoice: true,
          matchStatus: true,
          collectedAmount: true,
          courierCharge: true,
          returnCharge: true,
          otherDeduction: true,
          netPayable: true,
          allocation: { select: { id: true, netPayable: true } },
        },
      },
    },
  });
  if (!payment) throw new NotFoundError("Payment");
  if (payment.status === "CONFIRMED") {
    const pending = payment.lines.filter((line) => !line.allocation && line.matchStatus === "MATCHED");
    if (pending.length === 0) throw new ConflictError("This payment is already confirmed.");
  }
  if (payment.status === "VOID") throw new ConflictError("A voided payment cannot be confirmed.");

  const unmatched = payment.lines.filter((line) => line.matchStatus === "UNMATCHED");
  if (unmatched.length > 0) {
    throw new ConflictError(
      `${unmatched.length} settlement line(s) are unmatched. Match them to an order or exclude them before confirming.`,
    );
  }

  const confirmable = payment.lines.filter((line) => line.orderId && line.matchStatus === "MATCHED");

  return db.$transaction(async (tx) => {
    let allocated = 0;
    for (const line of confirmable) {
      if (!line.orderId) continue;
      if (line.allocation) {
        // A revision may change the amounts for an already-settled order.
        if (!D(line.allocation.netPayable).equals(D(line.netPayable))) {
          await tx.paymentSettlementCorrection.create({
            data: {
              orderId: line.orderId,
              allocationId: line.allocation.id,
              reason: `Payment ${payment.paymentId} re-confirmed with a different net payable.`,
              previousNetPayable: line.allocation.netPayable,
              correctedNetPayable: line.netPayable,
              createdById: input.actorId,
            },
          });
          await tx.paymentSettlementAllocation.update({
            where: { id: line.allocation.id },
            data: {
              collectedAmount: line.collectedAmount,
              courierCharge: line.courierCharge,
              returnCharge: line.returnCharge,
              otherDeduction: line.otherDeduction,
              netPayable: line.netPayable,
              settlementDate: new Date(),
            },
          });
        }
        continue;
      }

      await tx.paymentSettlementAllocation.create({
        data: {
          orderId: line.orderId,
          lineId: line.id,
          paymentDbId: payment.id,
          paymentBatchRef: payment.paymentId,
          collectedAmount: line.collectedAmount,
          courierCharge: line.courierCharge,
          returnCharge: line.returnCharge,
          otherDeduction: line.otherDeduction,
          netPayable: line.netPayable,
          settlementDate: new Date(),
          confirmedById: input.actorId,
        },
      });

      await tx.order.update({
        where: { id: line.orderId },
        data: {
          settlementPaymentId: payment.paymentId,
          settlementCollected: line.collectedAmount,
          settlementCourierCharge: line.courierCharge,
          settlementReturnCharge: line.returnCharge,
          settlementOtherDeduction: line.otherDeduction,
          settlementNetPayable: line.netPayable,
          settlementDate: new Date(),
          settlementStatus: "CONFIRMED",
          settlementUpdatedAt: new Date(),
          settlementBatchRef: payment.paymentId,
        },
      });
      allocated += 1;
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "CONFIRMED",
        confirmedAt: new Date(),
        confirmedById: input.actorId,
      },
    });

    await writeAudit(tx, {
      actorId: input.actorId,
      action: "payment.confirm",
      entityType: "Payment",
      entityId: payment.id,
      metadata: { paymentId: payment.paymentId, allocated },
    });

    return { allocated };
  });
}

export async function markPaymentReviewed(input: { paymentDbId: string; actorId: string; note?: string }) {
  const payment = await db.payment.findUnique({ where: { id: input.paymentDbId }, select: { id: true } });
  if (!payment) throw new NotFoundError("Payment");
  return db.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "REVIEWED",
        reviewedAt: new Date(),
        reviewedById: input.actorId,
        ...(input.note ? { notes: input.note } : {}),
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "payment.review",
      entityType: "Payment",
      entityId: payment.id,
    });
  });
}

export async function paymentHistory(limit = 25) {
  return db.paymentSettlementAllocation.findMany({
    orderBy: { confirmedAt: "desc" },
    take: limit,
    select: {
      id: true,
      paymentBatchRef: true,
      netPayable: true,
      collectedAmount: true,
      courierCharge: true,
      settlementDate: true,
      confirmedAt: true,
      order: { select: { id: true, orderNumber: true, customerName: true } },
    },
  });
}
