import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listReturns } from "@/server/services/returns";
import { db } from "@/server/db";
import { ActionForm } from "@/components/forms/action-form";
import { createReturnAction } from "@/server/actions/returns";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatDateTime } from "@/lib/dates";
import { RETURN_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Returns" };

export default async function ReturnsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("returns.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const status = firstParam(params.status);
  const orderId = firstParam(params.order);

  const [{ rows, total }, eligibleOrders, selectedOrder] = await Promise.all([
    listReturns({ status, page, pageSize, storeId: context.activeStore.id }),
    db.order.findMany({
      where: {
        storeId: context.activeStore.id,
        status: { in: ["DISPATCHED", "PARTIALLY_DELIVERED", "DELIVERED", "RETURN_IN_PROGRESS", "PARTIALLY_RETURNED"] },
      },
      orderBy: { placedAt: "desc" },
      take: 100,
      select: { id: true, orderNumber: true, customerName: true, status: true },
    }),
    orderId
      ? db.order.findFirst({
          where: { id: orderId, storeId: context.activeStore.id },
          select: {
            id: true,
            orderNumber: true,
            customerName: true,
            customerPhone: true,
            bookingStatus: true,
            items: {
              select: {
                id: true,
                sku: true,
                productName: true,
                quantity: true,
                dispatchedQty: true,
                deliveredQty: true,
                returnedQty: true,
                returnInProgressQty: true,
              },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link href="/orders" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Orders
          </Link>
          <h1 className="text-lg font-semibold text-slate-900">Returns</h1>
          <p className="text-sm text-slate-500">
            Returns waiting for physical receipt, inspection and stock restoration — {context.activeStore.name}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["", "AWAITING_PHYSICAL_RECEIPT", "RECEIVED", "INSPECTED", "CANCELLED"].map((value) => (
            <Link
              key={value || "all"}
              href={value ? `/orders/returns?status=${value}` : "/orders/returns"}
              className={
                (status ?? "") === value
                  ? "rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                  : "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
              }
            >
              {value ? RETURN_STATUS_LABELS[value] ?? value : "All"}
            </Link>
          ))}
        </div>
      </div>

      {can(context, "returns.create") ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <RotateCcw className="h-4 w-4 text-slate-400" /> Create a return
            </CardTitle>
            <span className="text-xs text-slate-500">Step {selectedOrder ? "2 of 2" : "1 of 2"}</span>
          </CardHeader>
          <CardBody>
            {!selectedOrder ? (
              <form method="get" action="/orders/returns" className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1">
                  <span className="field-label">Dispatched order</span>
                  <select name="order" className="input" required defaultValue="">
                    <option value="">Select an order…</option>
                    {eligibleOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.orderNumber} · {order.customerName} · {order.status.replaceAll("_", " ").toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800"
                >
                  Load items
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="text-slate-700">
                    <span className="font-mono">{selectedOrder.orderNumber}</span> · {selectedOrder.customerName} ·{" "}
                    {selectedOrder.customerPhone}
                  </p>
                  <Link href="/orders/returns" className="text-xs text-slate-500 hover:underline">
                    Choose a different order
                  </Link>
                </div>

                <ActionForm
                  action={createReturnAction}
                  submitLabel="Create return"
                  successPath={(data) => {
                    const created = data as { id?: string } | undefined;
                    return created?.id ? `/orders/returns/${created.id}` : null;
                  }}
                  className="space-y-3"
                >
                  <input type="hidden" name="orderId" value={selectedOrder.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className="field-label">Source</span>
                      <select name="source" className="input" defaultValue={selectedOrder.bookingStatus === "BOOKED" ? "COURIER" : "CUSTOMER"}>
                        <option value="COURIER">Courier return</option>
                        <option value="CUSTOMER">Customer return</option>
                      </select>
                      <span className="mt-1 block text-[11px] text-slate-500">
                        Courier returns wait in returns-awaiting-receipt; customer returns arrive from delivered units.
                      </span>
                    </label>
                    <label>
                      <span className="field-label">Reason</span>
                      <input name="reason" className="input" placeholder="Wrong size, damaged, refused…" />
                    </label>
                  </div>

                  <div className="space-y-2">
                    {selectedOrder.items.map((item) => {
                      const courierRemaining = Math.max(
                        0,
                        item.dispatchedQty - item.returnedQty - item.returnInProgressQty,
                      );
                      const customerRemaining = Math.max(0, item.deliveredQty - item.returnedQty);
                      return (
                        <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-slate-800">{item.productName}</p>
                            <p className="text-[11px] text-slate-500">
                              <span className="font-mono">{item.sku}</span> · ordered {item.quantity} · dispatched{" "}
                              {item.dispatchedQty} · delivered {item.deliveredQty}
                            </p>
                          </div>
                          <label className="w-24">
                            <span className="field-label">Return qty</span>
                            <input
                              name={`qty_${item.id}`}
                              type="number"
                              min={0}
                              max={Math.max(courierRemaining, customerRemaining)}
                              defaultValue={0}
                              className="input input-sm"
                            />
                          </label>
                          <input
                            name={`reason_${item.id}`}
                            className="input input-sm w-full sm:w-40"
                            placeholder="Line reason"
                          />
                        </div>
                      );
                    })}
                  </div>
                </ActionForm>
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Return register</CardTitle>
          <span className="text-xs text-slate-500">{total} return(s)</span>
        </CardHeader>

        {rows.length === 0 ? (
          <EmptyState title="No returns yet" description="Returns created from dispatched orders appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Return</th>
                  <th>Order</th>
                  <th className="hidden sm:table-cell">Requested</th>
                  <th>Status</th>
                  <th className="text-right">Units</th>
                  <th className="text-right">Accepted</th>
                  <th className="hidden md:table-cell">Received</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/orders/returns/${row.id}`} className="link font-mono text-xs">
                        {row.returnNumber}
                      </Link>
                      <p className="text-[11px] text-slate-500">{row.reason ?? "—"}</p>
                    </td>
                    <td>
                      <Link href={`/orders/${row.order.id}`} className="link font-mono text-[11px]">
                        {row.order.orderNumber}
                      </Link>
                      <p className="text-[11px] text-slate-500">{row.order.customerName}</p>
                    </td>
                    <td className="hidden text-xs text-slate-600 sm:table-cell">{formatDateTime(row.requestedAt)}</td>
                    <td>
                      <Badge tone={["INSPECTED", "RECEIVED"].includes(row.status) ? "success" : row.status === "PENDING" ? "neutral" : "warning"}>
                        {RETURN_STATUS_LABELS[row.status] ?? row.status}
                      </Badge>
                    </td>
                    <td className="text-right tabular-nums">{row.items.reduce((sum, item) => sum + item.quantity, 0)}</td>
                    <td className="text-right tabular-nums text-emerald-700">
                      {row.items.reduce((sum, item) => sum + item.acceptedQty, 0)}
                    </td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">{formatDateTime(row.receivedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          searchParams={params}
          basePath="/orders/returns"
          label="returns"
        />
      </Card>
    </div>
  );
}
