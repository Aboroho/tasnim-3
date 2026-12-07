import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { getPaymentForReview } from "@/server/services/payments";
import { NotFoundError } from "@/server/errors";
import { db } from "@/server/db";
import { ActionForm } from "@/components/forms/action-form";
import {
  confirmSettlementAction,
  excludeSettlementLineAction,
  fetchPaymentAction,
  matchSettlementLineAction,
  reviewPaymentAction,
} from "@/server/actions/payments";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";
import { PAYMENT_STATUS_LABELS, SETTLEMENT_MATCH_LABELS } from "@/lib/constants";

export const metadata = { title: "Settlement review" };

export default async function PaymentReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("payments.view");

  let payment: Awaited<ReturnType<typeof getPaymentForReview>>;
  try {
    payment = await getPaymentForReview(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const canConfirm = can(context, "payments.confirm");
  const unmatched = payment.lines.filter((line) => line.matchStatus === "UNMATCHED");
  // Unmatched and conflicted lines both need a human decision: matched by hand
  // (audited) or excluded from this batch.
  const needsDecision = payment.lines.filter(
    (line) => line.matchStatus === "UNMATCHED" || line.matchStatus === "CONFLICT",
  );
  const conflicts = payment.lines.filter((line) => line.matchStatus === "CONFLICT");
  const excluded = payment.lines.filter((line) => line.matchStatus === "EXCLUDED");
  const matched = payment.lines.filter((line) => line.matchStatus === "MATCHED");
  const allocated = payment.lines.filter((line) => line.allocation).length;

  const candidateOrders =
    needsDecision.length > 0
      ? await db.order.findMany({
          orderBy: { placedAt: "desc" },
          take: 200,
          select: { id: true, orderNumber: true, customerName: true, store: { select: { name: true } } },
        })
      : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href="/payments" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Payments
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold text-slate-900">{payment.paymentId}</h1>
            <Badge tone={payment.status === "CONFIRMED" ? "success" : payment.status === "VOID" ? "danger" : "warning"}>
              {PAYMENT_STATUS_LABELS[payment.status] ?? payment.status}
            </Badge>
            {payment.statusLabel ? <Badge tone="neutral">{payment.statusLabel}</Badge> : null}
          </div>
          <p className="text-sm text-slate-500">
            {payment.provider.name} · method {payment.method ?? "—"} · fetched {formatDateTime(payment.fetchedAt)}
          </p>
        </div>
        {can(context, "payments.create") ? (
          <ActionForm action={fetchPaymentAction} submitLabel="Refetch" submitSize="sm" submitVariant="outline">
            <input type="hidden" name="paymentId" value={payment.paymentId} />
            <span className="sr-only">Refetch payment</span>
          </ActionForm>
        ) : null}
      </div>

      {unmatched.length > 0 && payment.status !== "CONFIRMED" ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {unmatched.length} line(s) are unmatched. Confirmation is blocked until every line is matched or excluded.
        </p>
      ) : null}

      {conflicts.length > 0 && payment.status !== "CONFIRMED" ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {conflicts.length} line(s) conflict with existing order data. They are skipped when the batch is confirmed
          unless someone matches them by hand.
        </p>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Settlement lines</CardTitle>
              <span className="text-xs text-slate-500">
                {payment.lines.length} line(s) · {matched.length} matched · {allocated} allocated
                {excluded.length > 0 ? ` · ${excluded.length} excluded` : ""}
              </span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Match</th>
                    <th className="text-right">Collected</th>
                    <th className="text-right">Courier</th>
                    <th className="text-right">Return</th>
                    <th className="text-right">Other</th>
                    <th className="text-right">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {payment.lines.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <p className="font-mono text-[11px] text-slate-800">{line.invoice}</p>
                        {line.trackingCode ? (
                          <p className="font-mono text-[10px] text-slate-400">{line.trackingCode}</p>
                        ) : null}
                      </td>
                      <td>
                        <Badge
                          tone={
                            line.matchStatus === "MATCHED"
                              ? "success"
                              : line.matchStatus === "UNMATCHED"
                                ? "warning"
                                : line.matchStatus === "CONFLICT"
                                  ? "danger"
                                  : "neutral"
                          }
                        >
                          {SETTLEMENT_MATCH_LABELS[line.matchStatus] ?? line.matchStatus}
                        </Badge>
                        {line.order ? (
                          <Link href={`/orders/${line.order.id}`} className="link mt-0.5 block text-[11px]">
                            {line.order.orderNumber}
                          </Link>
                        ) : null}
                        {line.allocation ? (
                          <span className="mt-0.5 block text-[10px] text-emerald-700">
                            allocated {formatMoney(line.allocation.netPayable)}
                          </span>
                        ) : null}
                        {line.matchNote ? (
                          <p className="mt-0.5 text-[10px] text-slate-500">{line.matchNote}</p>
                        ) : null}
                      </td>
                      <td className="text-right tabular-nums">{formatMoney(line.collectedAmount)}</td>
                      <td className="text-right tabular-nums text-slate-500">{formatMoney(line.courierCharge)}</td>
                      <td className="text-right tabular-nums text-slate-500">{formatMoney(line.returnCharge)}</td>
                      <td className="text-right tabular-nums text-slate-500">{formatMoney(line.otherDeduction)}</td>
                      <td className="text-right tabular-nums font-medium">{formatMoney(line.netPayable)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {needsDecision.length > 0 && canConfirm && payment.status !== "CONFIRMED" ? (
            <Card>
              <CardHeader>
                <CardTitle>Lines that need a decision</CardTitle>
                <p className="text-[11px] text-slate-500">
                  Match a line to an order when the courier really paid for it, or exclude it so the batch can be
                  confirmed without touching any order.
                </p>
              </CardHeader>
              <CardBody className="space-y-3">
                {needsDecision.map((line) => (
                  <div key={line.id} className="space-y-2 rounded-lg border border-slate-200 p-2.5">
                    <div>
                      <p className="field-label">Invoice</p>
                      <p className="font-mono text-xs text-slate-800">{line.invoice}</p>
                      <p className="text-[10px] text-slate-500">
                        {formatMoney(line.collectedAmount)} collected · {formatMoney(line.netPayable)} net
                      </p>
                    </div>
                    <ActionForm
                      action={matchSettlementLineAction}
                      submitLabel="Match"
                      submitSize="sm"
                      className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
                    >
                      <input type="hidden" name="lineId" value={line.id} />
                      <input type="hidden" name="paymentDbId" value={payment.id} />
                      <label>
                        <span className="field-label">Order</span>
                        <select name="orderId" className="input input-sm" required defaultValue="">
                          <option value="">Select the order this line settles…</option>
                          {candidateOrders.map((order) => (
                            <option key={order.id} value={order.id}>
                              {order.orderNumber} · {order.customerName} · {order.store.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </ActionForm>
                    <ActionForm
                      action={excludeSettlementLineAction}
                      submitLabel="Exclude line"
                      submitSize="sm"
                      submitVariant="outline"
                      className="flex items-end gap-2"
                    >
                      <input type="hidden" name="lineId" value={line.id} />
                      <input type="hidden" name="paymentDbId" value={payment.id} />
                      <label className="flex-1">
                        <span className="field-label">Reason (optional)</span>
                        <input
                          type="text"
                          name="note"
                          className="input input-sm"
                          placeholder="Courier fee line, duplicate payment…"
                        />
                      </label>
                    </ActionForm>
                  </div>
                ))}
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Provider amount</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              <p className="flex justify-between">
                <span>Collected</span>
                <span className="tabular-nums">{formatMoney(payment.amount)}</span>
              </p>
              <p className="flex justify-between">
                <span>Courier charges</span>
                <span className="tabular-nums">{formatMoney(payment.courierCharges)}</span>
              </p>
              <p className="flex justify-between border-t border-slate-200 pt-1 text-sm font-semibold text-slate-900">
                <span>Net payable</span>
                <span className="tabular-nums">{formatMoney(payment.total)}</span>
              </p>
              <p className="pt-1">
                <span className="text-slate-400">Created</span> {formatDateTime(payment.providerCreatedAt)}
              </p>
              <p>
                <span className="text-slate-400">Ready</span> {formatDateTime(payment.providerReadyAt)}
              </p>
              <p>
                <span className="text-slate-400">Paid</span> {formatDateTime(payment.providerPaidAt)}
              </p>
              <p>
                <span className="text-slate-400">Confirmed</span> {formatDateTime(payment.confirmedAt)}
              </p>
              {payment.notes ? <p className="pt-1 text-slate-500">Note: {payment.notes}</p> : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Snapshots</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-[11px] text-slate-500">
              {payment.snapshots.map((snapshot) => (
                <p key={snapshot.id} className="break-all">
                  {formatDateTime(snapshot.fetchedAt)} · HTTP {snapshot.httpStatus} ·{" "}
                  <span className="font-mono">{snapshot.contentHash.slice(0, 16)}…</span>
                </p>
              ))}
            </CardBody>
          </Card>

          {canConfirm && payment.status !== "CONFIRMED" && payment.status !== "VOID" ? (
            <Card>
              <CardHeader>
                <CardTitle>Review &amp; confirm</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                {payment.status === "DRAFT" ? (
                  <ActionForm action={reviewPaymentAction} submitLabel="Mark reviewed" submitSize="sm">
                    <input type="hidden" name="paymentDbId" value={payment.id} />
                    <input name="note" className="input input-sm" placeholder="Review note (optional)" />
                  </ActionForm>
                ) : null}

                <ActionForm action={confirmSettlementAction} submitLabel="Confirm settlement" submitSize="sm">
                  <input type="hidden" name="paymentDbId" value={payment.id} />
                  <p className="text-[11px] text-slate-600">
                    Confirm writes one allocation per matched order in a single transaction. Each order&apos;s newest
                    settlement summary is updated; earlier batches remain in history.
                  </p>
                </ActionForm>
              </CardBody>
            </Card>
          ) : payment.status === "CONFIRMED" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Confirmed
                </CardTitle>
              </CardHeader>
              <CardBody className="text-xs text-slate-600">
                <p>{allocated} order allocation(s) written at {formatDateTime(payment.confirmedAt)}.</p>
                <p className="mt-1">
                  Refetching this payment later appends a new snapshot; already-allocated lines are not double-posted.
                </p>
                <Link href="/payments/history" className="link mt-2 inline-flex items-center gap-1 text-xs">
                  <RefreshCw className="h-3 w-3" /> Settlement history
                </Link>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
