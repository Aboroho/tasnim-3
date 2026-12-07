"use client";

import Link from "next/link";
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
  confirmDispatchAction,
  refreshTrackingAction,
  sendToCourierAction,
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
    trackingEvents: { id: string; status: string; message: string | null; occurredAt: string; source: string }[];
  } | null;
};

const BOOKABLE = new Set(["CONFIRMED", "PENDING"]);

export function OrderTable({
  rows,
  canBook,
  canDispatch,
  canCancel,
  canViewDelivery,
}: {
  rows: OrderTableRow[];
  canBook: boolean;
  canDispatch: boolean;
  canCancel: boolean;
  canViewDelivery: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [feedback, setFeedback] = useState<ActionState<undefined> | null>(null);

  const bookableSelected = selected.filter((id) => {
    const row = rows.find((entry) => entry.id === id);
    return row && BOOKABLE.has(row.status) && !row.bookingStatus;
  });

  const runAction = (
    action: ((state: ActionState<undefined>, formData: FormData) => Promise<ActionState<undefined>>),
    formData: FormData,
  ) => {
    startTransition(async () => {
      const result = await action(null, formData);
      setFeedback(result);
      if (result?.ok) router.refresh();
    });
  };

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));

  return (
    <div>
      {canBook ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2",
            bookableSelected.length > 0 ? "bg-brand-50" : "bg-white",
          )}
        >
          <p className="text-xs text-slate-600">
            {bookableSelected.length > 0
              ? `${bookableSelected.length} order(s) selected`
              : "Select confirmed orders to send to the courier."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bookableSelected.length === 0 || pending}
              onClick={() => {
                setFeedback(null);
                setReviewOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> Send to courier
            </button>
            {selected.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-xs text-slate-500 hover:underline"
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div
          className={cn(
            "flex items-start gap-1.5 border-b px-3 py-2 text-xs",
            feedback.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700",
          )}
          role="status"
        >
          {feedback.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5" /> : <AlertCircle className="mt-0.5 h-3.5 w-3.5" />}
          <span className="break-words">{feedback.ok ? feedback.message : feedback.error}</span>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              {canBook ? <th className="w-8" /> : null}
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
              return (
                <RowFragment key={row.id}>
                  <tr className={cn(isExpanded && "bg-slate-50")}>
                    {canBook ? (
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.includes(row.id)}
                          disabled={!eligible}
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
                      <p className="max-w-[10rem] truncate text-sm text-slate-800">{row.customerName}</p>
                      <p className="text-[11px] text-slate-500">{row.customerPhone}</p>
                    </td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">
                      {row.store.name}
                      <span className="block text-[11px] text-slate-400">{row.channel.name}</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <p className="tabular-nums text-sm font-medium text-slate-900">{formatAmount(row.totalAmount)}</p>
                      <p className="text-[11px] text-slate-400">COD {formatAmount(row.codAmount)}</p>
                    </td>
                    <td>
                      <Badge tone={ORDER_STATUS_TONES[row.status] ?? "neutral"}>
                        {INTERNAL_STATUS_LABELS[row.status] ?? row.status}
                      </Badge>
                    </td>
                    <td className="hidden sm:table-cell">
                      {row.booking?.latestCourierStatus ? (
                        <Badge tone={COURIER_STATUS_TONES[row.booking.latestCourierStatus] ?? "neutral"}>
                          {COURIER_STATUS_LABELS[row.booking.latestCourierStatus] ?? row.booking.latestCourierStatus}
                        </Badge>
                      ) : row.bookingStatus === "BOOKED" ? (
                        <Badge tone="info">Booked</Badge>
                      ) : (
                        <span className="text-xs text-slate-400">Not booked</span>
                      )}
                      {row.courierTrackingCode ? (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">{row.courierTrackingCode}</p>
                      ) : null}
                    </td>
                    <td className="hidden text-xs text-slate-600 lg:table-cell">
                      {row.items.length > 0 && row.status !== "PENDING" && row.status !== "CONFIRMED"
                        ? `${deliveredUnits}/${totalUnits} delivered`
                        : "—"}
                      {row.items.some((item) => item.returnInProgressQty > 0) ? (
                        <span className="block text-[10px] text-amber-600">return in progress</span>
                      ) : null}
                    </td>
                    <td className="hidden text-xs xl:table-cell">
                      {row.settlementStatus === "CONFIRMED" ? (
                        <span className="text-emerald-700">{formatAmount(row.settlementNetPayable ?? 0)}</span>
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
                        <ChevronDown className={cn("h-4 w-4 transition", isExpanded && "rotate-180")} />
                      </button>
                    </td>
                  </tr>

                  {isExpanded ? (
                    <tr>
                      <td colSpan={10} className="bg-slate-50/80 p-0">
                        <div className="grid gap-3 border-b border-slate-200 p-3 lg:grid-cols-3">
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Parcel</p>
                            <ul className="space-y-1 text-xs text-slate-700">
                              {row.items.map((item) => (
                                <li key={item.id} className="flex justify-between gap-2">
                                  <span className="min-w-0 truncate">
                                    {item.productName} · {item.variantName || item.sku}
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    ×{item.quantity} @ {formatAmount(item.unitPrice)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <p className="pt-1 text-[11px] text-slate-500">{row.deliveryAddress}</p>
                            {row.notes ? <p className="text-[11px] text-slate-500">Note: {row.notes}</p> : null}
                          </div>

                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Courier</p>
                            {row.booking ? (
                              <div className="space-y-1 text-xs text-slate-700">
                                <p>
                                  {row.booking.provider.name} · consignment{" "}
                                  <span className="font-mono">{row.booking.consignmentId ?? "—"}</span>
                                </p>
                                <p>
                                  Tracking <span className="font-mono">{row.booking.trackingCode ?? "—"}</span> · last sync{" "}
                                  {formatDateTime(row.booking.lastSyncedAt)}
                                </p>
                                <ul className="mt-1 space-y-0.5 border-l-2 border-slate-200 pl-2">
                                  {row.booking.trackingEvents.slice(0, 3).map((event) => (
                                    <li key={event.id} className="text-[11px] text-slate-500">
                                      <span className="font-medium text-slate-700">{event.status}</span> ·{" "}
                                      {formatDateTime(event.occurredAt)}
                                    </li>
                                  ))}
                                </ul>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <form
                                    action={(formData) => runAction(refreshTrackingAction, formData)}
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
                                    <form action={(formData) => runAction(confirmDispatchAction, formData)} className="inline">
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
                                  <p className="text-[11px] text-slate-400">Only confirmed orders can be booked.</p>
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
                                <p className="text-slate-500">{formatDateTime(row.settlementDate)}</p>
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
                                <form action={(formData) => runAction(cancelOrderAction, formData)} className="inline">
                                  <input type="hidden" name="orderId" value={row.id} />
                                  <input type="hidden" name="reason" value="Cancelled from order list" />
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
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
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
                    <span className="tabular-nums text-slate-600">COD {formatAmount(row.codAmount)}</span>
                  </div>
                  <p className="mt-1 text-slate-700">
                    {row.customerName} · {row.customerPhone}
                  </p>
                  <p className="text-slate-500">{row.deliveryAddress}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {row.items.map((item) => `${item.sku} ×${item.quantity}`).join(", ")}
                  </p>
                  {row.notes ? <p className="mt-1 text-[11px] text-slate-500">Note: {row.notes}</p> : null}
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
