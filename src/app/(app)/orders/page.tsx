import Link from "next/link";
import { Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listOrders } from "@/server/services/orders";
import { db } from "@/server/db";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { OrderTable, type OrderTableRow } from "@/features/orders/order-table";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { endOfDhakaDay, startOfDhakaDay } from "@/lib/dates";
import { INTERNAL_STATUS_LABELS, COURIER_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Orders" };

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("orders.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);

  const [{ rows, total }, channels] = await Promise.all([
    listOrders({
      storeId: context.activeStore.id,
      search: firstParam(params.q),
      status: firstParam(params.status),
      channelId: firstParam(params.channel),
      courierStatus: firstParam(params.courier),
      deliveryOutcome: firstParam(params.delivery),
      settlement: firstParam(params.settlement),
      from: startOfDhakaDay(firstParam(params.from)),
      to: endOfDhakaDay(firstParam(params.to)),
      page,
      pageSize,
      sort: "newest",
    }),
    db.salesChannel.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const tableRows: OrderTableRow[] = rows.map((row) => {
    const booking = row.bookings[0];
    return {
      id: row.id,
      orderNumber: row.orderNumber,
      placedAt: row.placedAt.toISOString(),
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      store: row.store,
      channel: row.channel,
      status: row.status,
      totalAmount: row.totalAmount.toString(),
      codAmount: row.codAmount.toString(),
      bookingStatus: row.bookingStatus,
      courierConsignmentId: row.courierConsignmentId,
      courierTrackingCode: row.courierTrackingCode,
      settlementStatus: row.settlementStatus,
      settlementNetPayable: row.settlementNetPayable?.toString() ?? null,
      settlementPaymentId: row.settlementPaymentId,
      settlementDate: row.settlementDate?.toISOString() ?? null,
      dispatchedAt: row.dispatchedAt?.toISOString() ?? null,
      bookedAt: row.bookedAt?.toISOString() ?? null,
      deliveryAddress: row.deliveryAddress,
      notes: row.notes,
      items: row.items.map((item) => ({
        id: item.id,
        sku: item.sku,
        productName: item.productName,
        variantName: item.variantName,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        dispatchedQty: item.dispatchedQty,
        deliveredQty: item.deliveredQty,
        returnedQty: item.returnedQty,
        returnInProgressQty: item.returnInProgressQty,
      })),
      booking: booking
        ? {
            id: booking.id,
            consignmentId: booking.consignmentId,
            trackingCode: booking.trackingCode,
            trackingLink: booking.trackingLink,
            latestCourierStatus: booking.latestCourierStatus,
            latestStatusAt: booking.latestStatusAt?.toISOString() ?? null,
            lastSyncedAt: booking.lastSyncedAt?.toISOString() ?? null,
            provider: booking.provider,
            trackingEvents: booking.trackingEvents.map((event) => ({
              id: event.id,
              status: event.status,
              message: event.message,
              occurredAt: event.occurredAt.toISOString(),
              source: event.source,
            })),
          }
        : null,
    };
  });

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Orders</h1>
          <p className="text-sm text-slate-500">
            {context.activeStore.name} · booking, dispatch, delivery and settlement in one place
          </p>
        </div>
        {can(context, "orders.create") ? (
          <div className="flex gap-2">
            <Link
              href="/orders/bulk"
              className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Bulk entry
            </Link>
            <Link
              href="/orders/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" /> Create order
            </Link>
          </div>
        ) : null}
      </div>

      <div className="card">
        <div className="border-b border-slate-200 p-3">
          <ListFilters
            fields={[
              {
                type: "search",
                name: "q",
                placeholder: "Order, customer, phone, SKU, consignment…",
              },
              {
                type: "select",
                name: "status",
                label: "Status",
                options: Object.entries(INTERNAL_STATUS_LABELS).map(([value, label]) => ({
                  value,
                  label,
                })),
              },
              {
                type: "select",
                name: "channel",
                label: "Channel",
                options: channels.map((channel) => ({ value: channel.id, label: channel.name })),
              },
              {
                type: "select",
                name: "courier",
                label: "Courier",
                options: [
                  { value: "NOT_BOOKED", label: "Not booked" },
                  ...Object.entries(COURIER_STATUS_LABELS).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ],
              },
              {
                type: "select",
                name: "delivery",
                label: "Delivery",
                options: [
                  { value: "PENDING", label: "Awaiting outcome" },
                  { value: "DELIVERED", label: "Delivered" },
                  { value: "PARTIALLY_DELIVERED", label: "Partially delivered" },
                  { value: "RETURN_IN_PROGRESS", label: "Return in progress" },
                  { value: "RETURNED", label: "Returned" },
                  { value: "PARTIALLY_RETURNED", label: "Partially returned" },
                ],
              },
              {
                type: "select",
                name: "settlement",
                label: "Settlement",
                options: [
                  { value: "UNSETTLED", label: "Unsettled" },
                  { value: "SETTLED", label: "Settled" },
                ],
              },
              { type: "date", name: "from", label: "From" },
              { type: "date", name: "to", label: "To" },
            ]}
          />
        </div>

        {tableRows.length === 0 ? (
          <EmptyState
            title="No orders match these filters"
            description="Try clearing filters or create a new order."
            action={
              can(context, "orders.create") ? (
                <Link href="/orders/new" className="link text-sm">
                  Create order
                </Link>
              ) : null
            }
          />
        ) : (
          <OrderTable
            rows={tableRows}
            canBook={can(context, "courier.book")}
            canDispatch={can(context, "courier.dispatch")}
            canCancel={can(context, "orders.cancel")}
            canChangeStatus={can(context, "orders.status")}
            canViewDelivery={can(context, "delivery.record")}
          />
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          searchParams={params}
          basePath="/orders"
          label="orders"
        />
      </div>
    </div>
  );
}
