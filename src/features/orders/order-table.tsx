"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  PackageCheck,
  RefreshCw,
  Send,
  Truck,
} from "lucide-react";
import { Badge, COURIER_STATUS_TONES, ORDER_STATUS_TONES } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { formatAmount } from "@/lib/money-format";
import { formatDateTime } from "@/lib/dates";
import { COURIER_STATUS_LABELS, INTERNAL_STATUS_LABELS } from "@/lib/constants";
import type { ActionState } from "@/server/errors";
import {
  cancelOrderAction,
  bulkChangeOrderStatusAction,
  confirmDispatchAction,
  refreshTrackingAction,
  sendToCourierAction,
  type BulkStatusResult,
} from "@/server/actions/orders";
import { cn } from "@/lib/utils";

export type OrderTableRow = {
  id: string;
  orderNumber: string;
  placedAt: string;
  customerName: string;
  customerPhone: string;
  store: { name: string; code: string };
  channel: { name: string };
  status: string;
  totalAmount: string;
  codAmount: string;
  bookingStatus: string | null;
  courierConsignmentId: string | null;
  courierTrackingCode: string | null;
  settlementStatus: string;
  settlementNetPayable: string | null;
  settlementPaymentId: string | null;
  settlementDate: string | null;
  dispatchedAt: string | null;
  bookedAt: string | null;
  deliveryAddress: string;
  notes: string | null;
  items: {
    id: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: string;
    dispatchedQty: number;
    deliveredQty: number;
    returnedQty: number;
    returnInProgressQty: number;
  }[];
  booking: {
    id: string;
    consignmentId: string | null;
    trackingCode: string | null;
    trackingLink: string | null;
    latestCourierStatus: string | null;
    latestStatusAt: string | null;
    lastSyncedAt: string | null;
    provider: { name: string };
    trackingEvents: {
      id: string;
      status: string;
      message: string | null;
      occurredAt: string;
      source: string;
    }[];
  } | null;
};

const BOOKABLE = new Set(["CONFIRMED"]);

export function OrderTable({
  rows,
  canBook,
  canDispatch,
  canCancel,
  canViewDelivery,
  canChangeStatus,
}: {
  rows: OrderTableRow[];
  canBook: boolean;
  canDispatch: boolean;
  canCancel: boolean;
  canViewDelivery: boolean;
  canChangeStatus: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<"CONFIRMED" | "CANCELLED">("CONFIRMED");
  const [cancelReason, setCancelReason] = useState("");
  const [bulkResult, setBulkResult] = useState<BulkStatusResult | null>(null);
  const [feedback, setFeedback] = useState<ActionState<undefined> | null>(null);

  const bookableSelected = selected.filter((id) => {
    const row = rows.find((entry) => entry.id === id);
    return row && BOOKABLE.has(row.status) && !row.bookingStatus;
  });

  const canUseBulkStatus = canChangeStatus || canCancel;
  const selectableRows = rows.filter(
    (row) => canUseBulkStatus || (canBook && BOOKABLE.has(row.status) && !row.bookingStatus),
  );
  const allPageSelected =
    selectableRows.length > 0 && selectableRows.every((row) => selected.includes(row.id));
  const selectedRows = rows.filter((row) => selected.includes(row.id));
  const statusGroups = selectedRows.reduce<Record<string, number>>((groups, row) => {
    groups[row.status] = (groups[row.status] ?? 0) + 1;
    return groups;
  }, {});

  const runAction = (
    action: (state: ActionState<undefined>, formData: FormData) => Promise<ActionState<undefined>>,
    formData: FormData,
  ) => {
    startTransition(async () => {
      const result = await action(null, formData);
      setFeedback(result);
      if (result?.ok) router.refresh();
    });
  };

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );

  return (
    <div>
      {canBook || canUseBulkStatus ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2",
            selected.length ? "bg-brand-50" : "bg-white",
          )}
        >
          <p className="text-xs text-slate-600">
            {selected.length
              ? `${selected.length} order(s) selected on this page`
              : "Select orders on this page to apply an action."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {canUseBulkStatus ? (
              <button
                type="button"
                disabled={selected.length === 0 || pending}
                onClick={() => {
                  setBulkResult(null);
                  setStatusTarget(canChangeStatus ? "CONFIRMED" : "CANCELLED");
                  setStatusOpen(true);
                }}
                className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Change status
              </button>
            ) : null}
            {canBook ? (
              <button
                type="button"
                disabled={bookableSelected.length === 0 || pending}
                onClick={() => {
                  setFeedback(null);
                  setReviewOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Send to courier ({bookableSelected.length})
              </button>
            ) : null}
            {selected.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-xs text-slate-500 hover:underline"
              >
                Clear selection
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {bulkResult ? (
        <div
          className="space-y-1 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          role="status"
        >
          <p className="font-medium text-slate-800">
            Status change result: {bulkResult.succeeded.length} succeeded,{" "}
            {bulkResult.failed.length} failed.
          </p>
          {bulkResult.failed.map((failure) => (
            <p key={failure.id} className="text-red-700">
              {failure.orderNumber}: {failure.reason}
            </p>
          ))}
          {bulkResult.succeeded.map((item) => (
            <p key={item.id} className="text-emerald-700">
              {item.orderNumber}: updated
            </p>
          ))}
        </div>
      ) : null}

      {feedback ? (
        <div
          className={cn(
            "flex items-start gap-1.5 border-b px-3 py-2 text-xs",
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700",
          )}
          role="status"
        >
          {feedback.ok ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5" />
          )}
          <span className="break-words">{feedback.ok ? feedback.message : feedback.error}</span>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              {canBook || canUseBulkStatus ? (
                <th className="w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all orders on this page"
                    checked={allPageSelected}
                    onChange={() =>
                      setSelected((current) =>
                        allPageSelected
                          ? current.filter((id) => !selectableRows.some((row) => row.id === id))
                          : Array.from(
                              new Set([...current, ...selectableRows.map((row) => row.id)]),
                            ),
                      )
                    }
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </th>
              ) : null}
              <th>Order</th>
              <th>Customer</th>
              <th className="hidden md:table-cell">Store / channel</th>
              <th className="text-right">Total</th>
              <th>Status</th>
              <th className="hidden sm:table-cell">Courier</th>
              <th className="hidden lg:table-cell">Delivery</th>
              <th className="hidden xl:table-cell">Settlement</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const eligible = BOOKABLE.has(row.status) && !row.bookingStatus;
              const isExpanded = expanded === row.id;
              const deliveredUnits = row.items.reduce((sum, item) => sum + item.deliveredQty, 0);
              const totalUnits = row.items.reduce((sum, item) => sum + item.quantity, 0);
              const itemGroups = Array.from(
                row.items.reduce((groups, item) => {
                  const group = groups.get(item.productName) ?? [];
                  group.push(item);
                  groups.set(item.productName, group);
                  return groups;
                }, new Map<string, typeof row.items>()),
              );
              return (
                <RowFragment key={row.id}>
                  <tr className={cn(isExpanded && "bg-slate-50")}>
                    {canBook || canUseBulkStatus ? (
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.includes(row.id)}
                          disabled={!canUseBulkStatus && !eligible}
                          onChange={() => toggle(row.id)}
                          aria-label={`Select ${row.orderNumber}`}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                      </td>
                    ) : null}
                    <td>
                      <Link href={`/orders/${row.id}`} className="link font-mono text-xs">
                        {row.orderNumber}
                      </Link>
                      <p className="text-[11px] text-slate-400">{formatDateTime(row.placedAt)}</p>
                    </td>
                    <td>
                      <p className="max-w-[10rem] truncate text-sm text-slate-800">
                        {row.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500">{row.customerPhone}</p>
                    </td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">
                      {row.store.name}
                      <span className="block text-[11px] text-slate-400">{row.channel.name}</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <p className="tabular-nums text-sm font-medium text-slate-900">
                        {formatAmount(row.totalAmount)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        COD {formatAmount(row.codAmount)}
                      </p>
                    </td>
                    <td>
                      <Badge tone={ORDER_STATUS_TONES[row.status] ?? "neutral"}>
                        {INTERNAL_STATUS_LABELS[row.status] ?? row.status}
                      </Badge>
                    </td>
                    <td className="hidden sm:table-cell">
                      {row.booking?.latestCourierStatus ? (
                        <Badge
                          tone={COURIER_STATUS_TONES[row.booking.latestCourierStatus] ?? "neutral"}
                        >
                          {COURIER_STATUS_LABELS[row.booking.latestCourierStatus] ??
                            row.booking.latestCourierStatus}
                        </Badge>
                      ) : row.bookingStatus === "BOOKED" ? (
                        <Badge tone="info">Booked</Badge>
                      ) : (
                        <span className="text-xs text-slate-400">Not booked</span>
                      )}
                      {row.courierTrackingCode ? (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {row.courierTrackingCode}
                        </p>
                      ) : null}
                    </td>
                    <td className="hidden text-xs text-slate-600 lg:table-cell">
                      {row.items.length > 0 &&
                      row.status !== "PENDING" &&
                      row.status !== "CONFIRMED"
                        ? `${deliveredUnits}/${totalUnits} delivered`
                        : "—"}
                      {row.items.some((item) => item.returnInProgressQty > 0) ? (
                        <span className="block text-[10px] text-amber-600">return in progress</span>
                      ) : null}
                    </td>
                    <td className="hidden text-xs xl:table-cell">
                      {row.settlementStatus === "CONFIRMED" ? (
                        <span className="text-emerald-700">
                          {formatAmount(row.settlementNetPayable ?? 0)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Unsettled</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setExpanded(isExpanded ? null : row.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label={isExpanded ? "Collapse" : "Expand"}
                        aria-expanded={isExpanded}
                      >
                        <ChevronDown
                          className={cn("h-4 w-4 transition", isExpanded && "rotate-180")}
                        />
                      </button>
                    </td>
                  </tr>

                  {isExpanded ? (
                    <tr>
                      <td
                        colSpan={canBook || canUseBulkStatus ? 10 : 9}
                        className="bg-slate-50/80 p-0"
                      >
                        <div className="grid gap-3 border-b border-slate-200 p-3 lg:grid-cols-3">
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Parcel
                            </p>
                            <ul className="space-y-1 text-xs text-slate-700">
                              {itemGroups.map(([productName, items]) => (
                                <Fragment key={productName}>
                                  <li className="font-semibold text-slate-800">{productName}</li>
                                  {items.map((item) => (
                                    <li key={item.id} className="flex justify-between gap-2 pl-3">
                                      <span className="min-w-0 truncate font-mono text-[11px]">
                                        {item.variantName || item.sku}
                                      </span>
                                      <span className="shrink-0 tabular-nums">
                                        ×{item.quantity} @ {formatAmount(item.unitPrice)}
                                      </span>
                                    </li>
                                  ))}
                                </Fragment>
                              ))}
                            </ul>
                            <p className="pt-1 text-[11px] text-slate-500">{row.deliveryAddress}</p>
                            {row.notes ? (
                              <p className="text-[11px] text-slate-500">Note: {row.notes}</p>
                            ) : null}
                          </div>

                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Courier
                            </p>
                            {row.booking ? (
                              <div className="space-y-1 text-xs text-slate-700">
                                <p>
                                  {row.booking.provider.name} · consignment{" "}
                                  <span className="font-mono">
                                    {row.booking.consignmentId ?? "—"}
                                  </span>
                                </p>
                                <p>
                                  Tracking{" "}
                                  <span className="font-mono">
                                    {row.booking.trackingCode ?? "—"}
                                  </span>{" "}
                                  · last sync {formatDateTime(row.booking.lastSyncedAt)}
                                </p>
                                <ul className="mt-1 space-y-0.5 border-l-2 border-slate-200 pl-2">
                                  {row.booking.trackingEvents.slice(0, 3).map((event) => (
                                    <li key={event.id} className="text-[11px] text-slate-500">
                                      <span className="font-medium text-slate-700">
                                        {event.status}
                                      </span>{" "}
                                      · {formatDateTime(event.occurredAt)}
                                    </li>
                                  ))}
                                </ul>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <form
                                    action={(formData) =>
                                      runAction(refreshTrackingAction, formData)
                                    }
                                    className="inline"
                                  >
                                    <input type="hidden" name="bookingId" value={row.booking.id} />
                                    <input type="hidden" name="orderId" value={row.id} />
                                    <button
                                      type="submit"
                                      disabled={pending}
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                    >
                                      <RefreshCw className="h-3 w-3" /> Refresh status
                                    </button>
                                  </form>
                                  {canDispatch && row.status === "READY_TO_DISPATCH" ? (
                                    <form
                                      action={(formData) =>
                                        runAction(confirmDispatchAction, formData)
                                      }
                                      className="inline"
                                    >
                                      <input type="hidden" name="orderId" value={row.id} />
                                      <button
                                        type="submit"
                                        disabled={pending}
                                        className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2 text-[11px] font-medium text-white hover:bg-slate-800"
                                      >
                                        <PackageCheck className="h-3 w-3" /> Confirm dispatch
                                      </button>
                                    </form>
                                  ) : null}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2 text-xs text-slate-600">
                                <p>Not booked with a courier yet.</p>
                                {canBook && eligible ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelected([row.id]);
                                      setFeedback(null);
                                      setReviewOpen(true);
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-md bg-brand-600 px-2 text-[11px] font-medium text-white hover:bg-brand-700"
                                  >
                                    <Truck className="h-3 w-3" /> Send this order
                                  </button>
                                ) : null}
                                {row.status !== "CONFIRMED" && row.status !== "PENDING" ? (
                                  <p className="text-[11px] text-slate-400">
                                    Only confirmed orders can be booked.
                                  </p>
                                ) : null}
                              </div>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Settlement
                            </p>
                            {row.settlementStatus === "CONFIRMED" ? (
                              <div className="space-y-0.5 text-xs text-slate-700">
                                <p>Payment ID {row.settlementPaymentId}</p>
                                <p>Net payable {formatAmount(row.settlementNetPayable ?? 0)}</p>
                                <p className="text-slate-500">
                                  {formatDateTime(row.settlementDate)}
                                </p>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-500">No confirmed settlement yet.</p>
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                              {canViewDelivery ? (
                                <Link
                                  href={`/orders/${row.id}#delivery`}
                                  className="inline-flex h-7 items-center rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Delivery outcomes
                                </Link>
                              ) : null}
                              {canCancel && ["PENDING", "CONFIRMED"].includes(row.status) ? (
                                <form
                                  action={(formData) => runAction(cancelOrderAction, formData)}
                                  className="inline"
                                >
                                  <input type="hidden" name="orderId" value={row.id} />
                                  <input
                                    type="hidden"
                                    name="reason"
                                    value="Cancelled from order list"
                                  />
                                  <button
                                    type="submit"
                                    disabled={pending}
                                    className="inline-flex h-7 items-center rounded-md border border-red-200 bg-white px-2 text-[11px] font-medium text-red-600 hover:bg-red-50"
                                  >
                                    Cancel order
                                  </button>
                                </form>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </RowFragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="Change internal order status"
        description="Each selected order is checked independently against the current workflow, permissions, and active store."
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setStatusOpen(false)}
              className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="bulk-status-form"
              disabled={
                pending ||
                selectedRows.length === 0 ||
                (statusTarget === "CANCELLED" && cancelReason.trim().length < 3)
              }
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirm change
            </button>
          </div>
        }
      >
        <form
          id="bulk-status-form"
          className="space-y-4"
          action={(formData) => {
            for (const id of selected) formData.append("orderIds", id);
            startTransition(async () => {
              const result = await bulkChangeOrderStatusAction(null, formData);
              if (result?.ok && result.data) {
                setBulkResult(result.data);
                if (result.data.succeeded.length) router.refresh();
                setStatusOpen(false);
              } else {
                setFeedback(
                  result && !result.ok
                    ? { ok: false, error: result.error }
                    : { ok: false, error: "The bulk change could not be completed." },
                );
              }
            });
          }}
        >
          <input type="hidden" name="targetStatus" value={statusTarget} />
          <input type="hidden" name="reason" value={cancelReason} />
          {feedback && !feedback.ok ? (
            <p
              className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700"
              role="alert"
            >
              {feedback.error}
            </p>
          ) : null}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <p className="font-medium text-slate-800">{selectedRows.length} selected order(s)</p>
            <p className="mt-1 text-xs text-slate-600">
              Current statuses:{" "}
              {Object.entries(statusGroups)
                .map(([status, count]) => `${INTERNAL_STATUS_LABELS[status] ?? status}: ${count}`)
                .join(" · ")}
            </p>
          </div>
          <label className="block">
            <span className="field-label">Target internal status *</span>
            <select
              className="input"
              value={statusTarget}
              onChange={(event) => setStatusTarget(event.target.value as "CONFIRMED" | "CANCELLED")}
            >
              {canChangeStatus ? <option value="CONFIRMED">Confirmed</option> : null}
              {canCancel ? <option value="CANCELLED">Cancelled</option> : null}
            </select>
          </label>
          {statusTarget === "CANCELLED" ? (
            <label className="block">
              <span className="field-label">Cancellation reason *</span>
              <textarea
                className="input min-h-20 py-2"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Reason for cancellation"
              />
            </label>
          ) : null}
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {statusTarget === "CANCELLED"
              ? "Eligible cancellations release their variant-level stock reservations. Dispatched or delivered orders must use the returns workflow; courier bookings cannot be cancelled here."
              : "Only pending orders can be confirmed. Confirmation does not dispatch stock; dispatch and delivery remain available only through their dedicated workflows."}
          </div>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 text-xs">
            {selectedRows.map((row) => (
              <p key={row.id} className="flex justify-between gap-2">
                <span className="font-mono">{row.orderNumber}</span>
                <span>
                  {INTERNAL_STATUS_LABELS[row.status] ?? row.status} →{" "}
                  {INTERNAL_STATUS_LABELS[statusTarget]}
                </span>
              </p>
            ))}
          </div>
        </form>
      </Modal>

      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Send to courier — review"
        description="Check the parcel details before booking with the courier. Booking does not move stock."
        size="xl"
        footer={
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {bookableSelected.length} parcel(s) · booking is not reversible from here
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"
              >
                Back
              </button>
              <button
                type="submit"
                form="send-to-courier-form"
                disabled={pending || bookableSelected.length === 0}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {pending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Confirm booking
              </button>
            </div>
          </div>
        }
      >
        <form
          id="send-to-courier-form"
          action={(formData) => {
            runAction(sendToCourierAction, formData);
            setReviewOpen(false);
          }}
          className="space-y-2"
        >
          {bookableSelected.map((id) => (
            <input key={id} type="hidden" name="orderIds" value={id} />
          ))}
          <div className="space-y-2">
            {rows
              .filter((row) => bookableSelected.includes(row.id))
              .map((row) => (
                <div key={row.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-slate-800">{row.orderNumber}</span>
                    <span className="tabular-nums text-slate-600">
                      COD {formatAmount(row.codAmount)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">
                    {row.customerName} · {row.customerPhone}
                  </p>
                  <p className="text-slate-500">{row.deliveryAddress}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {row.items.map((item) => `${item.sku} ×${item.quantity}`).join(", ")}
                  </p>
                  {row.notes ? (
                    <p className="mt-1 text-[11px] text-slate-500">Note: {row.notes}</p>
                  ) : null}
                </div>
              ))}
          </div>
        </form>
      </Modal>
    </div>
  );
}

function RowFragment({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
