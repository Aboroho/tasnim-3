import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, RotateCcw, Truck } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { getOrderDetail } from "@/server/services/orders";
import { NotFoundError } from "@/server/errors";
import { ActionForm } from "@/components/forms/action-form";
import {
  addOrderNoteAction,
  cancelOrderAction,
  confirmDispatchAction,
  confirmOrderAction,
  refreshTrackingAction,
  sendToCourierAction,
} from "@/server/actions/orders";
import { DeliveryForm } from "@/features/orders/delivery-form";
import { Badge, COURIER_STATUS_TONES, ORDER_STATUS_TONES } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";
import { COURIER_STATUS_LABELS, INTERNAL_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Order" };

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  const context = await requireStoreContext("orders.view");

  let order: Awaited<ReturnType<typeof getOrderDetail>>;
  try {
    order = await getOrderDetail(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (order.store.id !== context.activeStore.id) notFound();

  const booking = order.bookings[0];
  const canBook = can(context, "courier.book");
  const canDispatch = can(context, "courier.dispatch");
  const canCancel = can(context, "orders.cancel");
  const canRecordDelivery = can(context, "delivery.record");
  const dispatched = order.items.some((item) => item.dispatchedQty > 0);
  const itemGroups = Array.from(
    order.items.reduce((groups, item) => {
      const group = groups.get(item.productName) ?? [];
      group.push(item);
      groups.set(item.productName, group);
      return groups;
    }, new Map<string, typeof order.items>()),
  );

  return (
    <div className="space-y-3">
      {created ? (
        <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> Order created. Stock is reserved for{" "}
          {order.store.name}.
        </p>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            href="/orders"
            className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Orders
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold text-slate-900">{order.orderNumber}</h1>
            <Badge tone={ORDER_STATUS_TONES[order.status] ?? "neutral"}>
              {INTERNAL_STATUS_LABELS[order.status] ?? order.status}
            </Badge>
            {order.bookingStatus === "BOOKED" ? <Badge tone="info">Courier booked</Badge> : null}
            {order.isExchange ? <Badge tone="brand">Exchange replacement</Badge> : null}
          </div>
          <p className="text-sm text-slate-500">
            {formatDateTime(order.placedAt)} · {order.store.name} · {order.channel.name}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canBook && order.status === "CONFIRMED" && order.bookingStatus !== "BOOKED" ? (
            <ActionForm action={sendToCourierAction} submitLabel="Send to courier" submitSize="sm">
              <input type="hidden" name="orderIds" value={order.id} />
              <span className="sr-only">Send to courier</span>
            </ActionForm>
          ) : null}
          {canDispatch && order.status === "READY_TO_DISPATCH" ? (
            <ActionForm
              action={confirmDispatchAction}
              submitLabel="Confirm dispatch"
              submitSize="sm"
            >
              <input type="hidden" name="orderId" value={order.id} />
              <span className="sr-only">Confirm dispatch</span>
            </ActionForm>
          ) : null}
          {order.status === "PENDING" && can(context, "orders.status") ? (
            <form action={confirmOrderAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button
                type="submit"
                className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Mark confirmed
              </button>
            </form>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Items</CardTitle>
              <span className="text-xs text-slate-500">
                Snapshots preserved from the moment of sale
              </span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="text-right">Unit price</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Discount</th>
                    <th className="text-right">Line total</th>
                    <th className="hidden text-right sm:table-cell">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {itemGroups.map(([productName, items]) => (
                    <Fragment key={productName}>
                      <tr className="bg-slate-50">
                        <td colSpan={6} className="text-xs font-semibold text-slate-800">
                          {productName}
                        </td>
                      </tr>
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <p className="pl-4 text-xs text-slate-700">
                              <span className="font-mono">{item.sku}</span>
                              {item.attributesText ? ` · ${item.attributesText}` : ""}
                            </p>
                          </td>
                          <td className="text-right tabular-nums">{formatMoney(item.unitPrice)}</td>
                          <td className="text-right tabular-nums">{item.quantity}</td>
                          <td className="text-right tabular-nums text-slate-500">
                            {formatMoney(item.lineDiscount)}
                          </td>
                          <td className="text-right tabular-nums font-medium">
                            {formatMoney(item.lineTotal)}
                          </td>
                          <td className="hidden text-right text-[11px] text-slate-500 sm:table-cell">
                            {item.dispatchedQty === 0
                              ? "Not dispatched"
                              : `D ${item.deliveredQty} / R ${item.returnedQty} / P ${item.returnInProgressQty}`}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-1 border-t border-slate-200 p-3 text-xs text-slate-600 sm:grid-cols-2">
              <div className="space-y-0.5">
                <p className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatMoney(order.subtotal)}</span>
                </p>
                <p className="flex justify-between">
                  <span>Line discounts</span>
                  <span className="tabular-nums">−{formatMoney(order.lineDiscountTotal)}</span>
                </p>
                <p className="flex justify-between">
                  <span>Order discount</span>
                  <span className="tabular-nums">−{formatMoney(order.orderDiscount)}</span>
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="flex justify-between">
                  <span>Shipping</span>
                  <span className="tabular-nums">{formatMoney(order.shippingCharge)}</span>
                </p>
                <p className="flex justify-between">
                  <span>Packaging</span>
                  <span className="tabular-nums">{formatMoney(order.packagingCharge)}</span>
                </p>
                <p className="flex justify-between border-t border-slate-200 pt-1 text-sm font-semibold text-slate-900">
                  <span>Total</span>
                  <span className="tabular-nums">{formatMoney(order.totalAmount)}</span>
                </p>
                <p className="flex justify-between font-medium text-slate-700">
                  <span>COD</span>
                  <span className="tabular-nums">{formatMoney(order.codAmount)}</span>
                </p>
              </div>
            </div>
          </Card>

          <Card id="delivery">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Truck className="h-4 w-4 text-slate-400" /> Delivery outcomes
              </CardTitle>
              <span className="text-xs text-slate-500">
                {dispatched
                  ? "Record what the courier reports per item"
                  : "Available after dispatch is confirmed"}
              </span>
            </CardHeader>
            <CardBody>
              {dispatched && canRecordDelivery ? (
                <DeliveryForm
                  orderId={order.id}
                  lines={order.items.map((item) => ({
                    orderItemId: item.id,
                    sku: item.sku,
                    productName: item.productName,
                    variantName: item.attributesText ?? item.variantName,
                    dispatchedQty: item.dispatchedQty,
                    deliveredQty: item.deliveredQty,
                    returnedQty: item.returnedQty,
                    returnInProgressQty: item.returnInProgressQty,
                  }))}
                />
              ) : (
                <div className="space-y-2 text-sm text-slate-600">
                  {!dispatched ? (
                    <p>
                      Nothing is dispatched yet. Confirm physical handover first — courier booking
                      alone does not move stock.
                    </p>
                  ) : (
                    <p>You do not have permission to record delivery outcomes.</p>
                  )}
                  {order.items.some((item) => item.outcomes.length > 0) ? (
                    <ul className="space-y-1 text-xs text-slate-500">
                      {order.items.flatMap((item) =>
                        item.outcomes.map((outcome) => (
                          <li key={outcome.id}>
                            {item.sku}: {outcome.quantity}{" "}
                            {outcome.type.toLowerCase().replaceAll("_", " ")} ·{" "}
                            {formatDateTime(outcome.createdAt)}
                          </li>
                        )),
                      )}
                    </ul>
                  ) : null}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Activity &amp; status history</CardTitle>
            </CardHeader>
            <CardBody className="space-y-3">
              <ol className="space-y-2 border-l border-slate-200 pl-3 text-xs">
                {order.statusHistory.map((entry) => (
                  <li key={entry.id}>
                    <p className="font-medium text-slate-800">
                      {entry.fromStatus ? `${INTERNAL_STATUS_LABELS[entry.fromStatus]} → ` : ""}
                      {INTERNAL_STATUS_LABELS[entry.toStatus] ?? entry.toStatus}
                    </p>
                    <p className="text-slate-500">
                      {formatDateTime(entry.createdAt)}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </p>
                  </li>
                ))}
              </ol>

              {order.notesHistory.length > 0 ? (
                <div className="space-y-1 border-t border-slate-200 pt-2">
                  {order.notesHistory.map((note) => (
                    <p key={note.id} className="text-xs text-slate-600">
                      <span className="text-slate-400">{formatDateTime(note.createdAt)}</span> ·{" "}
                      {note.note}
                    </p>
                  ))}
                </div>
              ) : null}

              {can(context, "orders.update") ? (
                <ActionForm
                  action={addOrderNoteAction}
                  submitLabel="Add note"
                  submitSize="sm"
                  className="flex gap-2"
                >
                  <input type="hidden" name="orderId" value={order.id} />
                  <input
                    name="note"
                    className="input input-sm"
                    placeholder="Internal note…"
                    required
                  />
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Customer</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-sm">
              <p className="font-medium text-slate-800">{order.customerName}</p>
              <p className="text-slate-600">{order.customerPhone}</p>
              {order.customerAltPhone ? (
                <p className="text-slate-500">{order.customerAltPhone}</p>
              ) : null}
              <p className="pt-1 text-xs text-slate-600">{order.deliveryAddress}</p>
              <p className="text-xs text-slate-500">
                {[order.deliveryArea, order.deliveryCity].filter(Boolean).join(", ") || "—"}
              </p>
              <Link href={`/customers/${order.customer.id}`} className="link text-xs">
                Customer history
              </Link>
              {order.notes ? (
                <p className="pt-1 text-xs text-amber-700">Note: {order.notes}</p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Courier</CardTitle>
              {booking?.latestCourierStatus ? (
                <Badge tone={COURIER_STATUS_TONES[booking.latestCourierStatus] ?? "neutral"}>
                  {COURIER_STATUS_LABELS[booking.latestCourierStatus] ??
                    booking.latestCourierStatus}
                </Badge>
              ) : (
                <Badge tone="muted">Not booked</Badge>
              )}
            </CardHeader>
            <CardBody className="space-y-2 text-xs text-slate-600">
              {booking ? (
                <>
                  <p>
                    {booking.provider.name} · consignment{" "}
                    <span className="font-mono">{booking.consignmentId}</span>
                  </p>
                  <p>
                    Tracking <span className="font-mono">{booking.trackingCode ?? "—"}</span>
                  </p>
                  <p>Booked {formatDateTime(booking.bookedAt)}</p>
                  <p>Last sync {formatDateTime(booking.lastSyncedAt)}</p>
                  {booking.trackingEvents.length > 0 ? (
                    <ul className="space-y-1 border-l border-slate-200 pl-2">
                      {booking.trackingEvents.map((event) => (
                        <li key={event.id}>
                          <span className="font-medium text-slate-700">{event.status}</span> ·{" "}
                          {formatDateTime(event.occurredAt)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <ActionForm
                    action={refreshTrackingAction}
                    submitLabel="Refresh status"
                    submitSize="sm"
                  >
                    <input type="hidden" name="bookingId" value={booking.id} />
                    <input type="hidden" name="orderId" value={order.id} />
                  </ActionForm>
                  <p className="text-[11px] text-slate-400">
                    Courier status is provider-managed and read-only. Booking does not move stock;
                    confirmed dispatch does.
                  </p>
                </>
              ) : (
                <p>
                  No booking yet. Use <strong>Send to courier</strong> to create the consignment,
                  then confirm dispatch after physical handover.
                </p>
              )}

              {order.bookingAttempts.length > 0 ? (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1 font-medium text-slate-700">Booking attempts</p>
                  <ul className="space-y-0.5">
                    {order.bookingAttempts.map((attempt) => (
                      <li key={attempt.id}>
                        #{attempt.attemptNumber} {attempt.result.toLowerCase()} ·{" "}
                        {formatDateTime(attempt.requestSentAt)}
                        {attempt.errorMessage ? ` · ${attempt.errorMessage}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Settlement</CardTitle>
              <Badge tone={order.settlementStatus === "CONFIRMED" ? "success" : "muted"}>
                {order.settlementStatus === "CONFIRMED" ? "Settled" : "Unsettled"}
              </Badge>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              {order.settlementStatus === "CONFIRMED" ? (
                <>
                  <p>Payment ID {order.settlementPaymentId}</p>
                  <p>Collected {formatMoney(order.settlementCollected ?? 0)}</p>
                  <p>Courier charge {formatMoney(order.settlementCourierCharge ?? 0)}</p>
                  <p>Return charge {formatMoney(order.settlementReturnCharge ?? 0)}</p>
                  <p>Other deductions {formatMoney(order.settlementOtherDeduction ?? 0)}</p>
                  <p className="font-medium text-slate-800">
                    Net payable {formatMoney(order.settlementNetPayable ?? 0)}
                  </p>
                  <p>Settled {formatDateTime(order.settlementDate)}</p>
                </>
              ) : (
                <p>
                  No confirmed settlement. Settlement data is managed from the Payments section.
                </p>
              )}

              {order.settlementAllocations.length > 0 ? (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1 font-medium text-slate-700">All settlement batches</p>
                  <ul className="space-y-1">
                    {order.settlementAllocations.map((allocation) => (
                      <li key={allocation.id} className="flex justify-between gap-2">
                        <span>{allocation.paymentBatchRef}</span>
                        <span className="tabular-nums">{formatMoney(allocation.netPayable)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Returns</CardTitle>
              <Link href="/orders/returns" className="link text-xs">
                All returns
              </Link>
            </CardHeader>
            <CardBody className="space-y-2 text-xs text-slate-600">
              {order.returns.length === 0 ? (
                <p>No returns recorded for this order.</p>
              ) : (
                <ul className="space-y-1">
                  {order.returns.map((record) => (
                    <li key={record.id}>
                      <Link href={`/orders/returns/${record.id}`} className="link font-mono">
                        {record.returnNumber}
                      </Link>{" "}
                      · {record.status.toLowerCase().replaceAll("_", " ")} ·{" "}
                      {record.items.reduce((sum, item) => sum + item.quantity, 0)} unit(s)
                    </li>
                  ))}
                </ul>
              )}
              {can(context, "returns.create") && dispatched ? (
                <Link
                  href={`/orders/returns?order=${order.id}`}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700"
                >
                  <RotateCcw className="h-3 w-3" /> Create return
                </Link>
              ) : null}
            </CardBody>
          </Card>

          {canCancel && ["PENDING", "CONFIRMED"].includes(order.status) ? (
            <Card>
              <CardHeader>
                <CardTitle>Cancel order</CardTitle>
              </CardHeader>
              <CardBody>
                <ActionForm
                  action={cancelOrderAction}
                  submitLabel="Cancel order"
                  submitVariant="danger"
                  submitSize="sm"
                >
                  <input type="hidden" name="orderId" value={order.id} />
                  <input
                    name="reason"
                    className="input input-sm"
                    placeholder="Reason for cancellation"
                    required
                  />
                  <p className="text-[11px] text-slate-500">
                    Cancelling releases the stock reservation and is recorded in the audit trail.
                  </p>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
