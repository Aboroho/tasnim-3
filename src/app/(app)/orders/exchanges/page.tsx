import Link from "next/link";
import { ArrowLeft, Repeat } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listExchanges } from "@/server/services/returns";
import { variantsForPicker } from "@/server/services/catalog";
import { db } from "@/server/db";
import { ActionForm } from "@/components/forms/action-form";
import { createExchangeAction, fulfilExchangeAction } from "@/server/actions/returns";
import { VariantSelect } from "@/components/forms/variant-select";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Exchanges" };

export default async function ExchangesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("exchanges.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const orderId = firstParam(params.order);

  const [{ rows, total }, deliveredOrders, variants, selectedOrder] = await Promise.all([
    listExchanges({ storeId: context.activeStore.id, page, pageSize }),
    db.order.findMany({
      where: {
        storeId: context.activeStore.id,
        status: { in: ["DELIVERED", "PARTIALLY_DELIVERED", "PARTIALLY_RETURNED", "RETURNED"] },
      },
      orderBy: { placedAt: "desc" },
      take: 100,
      select: { id: true, orderNumber: true, customerName: true },
    }),
    variantsForPicker({ storeId: context.activeStore.id, take: 300 }),
    orderId
      ? db.order.findFirst({
          where: { id: orderId, storeId: context.activeStore.id },
          select: {
            id: true,
            orderNumber: true,
            customerName: true,
            items: {
              select: {
                id: true,
                sku: true,
                productName: true,
                quantity: true,
                deliveredQty: true,
                returnedQty: true,
              },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const variantOptions = variants.flatMap((product) =>
    product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      label: variant.attributesText || "Standard variant",
      productName: product.name,
      available: variant.available,
    })),
  );

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/orders"
          className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Orders
        </Link>
        <h1 className="text-lg font-semibold text-slate-900">Exchanges</h1>
        <p className="text-sm text-slate-500">
          Replacement orders stay linked to the original — the original order is never rewritten.
        </p>
      </div>

      {can(context, "exchanges.create") ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Repeat className="h-4 w-4 text-slate-400" /> Create an exchange
            </CardTitle>
            <span className="text-xs text-slate-500">
              Step {selectedOrder ? "2 of 2" : "1 of 2"}
            </span>
          </CardHeader>
          <CardBody>
            {!selectedOrder ? (
              <form
                method="get"
                action="/orders/exchanges"
                className="flex flex-wrap items-end gap-2"
              >
                <label className="min-w-0 flex-1">
                  <span className="field-label">Delivered order</span>
                  <select name="order" className="input" required defaultValue="">
                    <option value="">Select an order…</option>
                    {deliveredOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.orderNumber} · {order.customerName}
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
                    <span className="font-mono">{selectedOrder.orderNumber}</span> ·{" "}
                    {selectedOrder.customerName}
                  </p>
                  <Link href="/orders/exchanges" className="text-xs text-slate-500 hover:underline">
                    Choose a different order
                  </Link>
                </div>

                <ActionForm
                  action={createExchangeAction}
                  submitLabel="Create exchange"
                  className="space-y-3"
                  successPath="/orders/exchanges"
                >
                  <input type="hidden" name="originalOrderId" value={selectedOrder.id} />
                  <div className="space-y-2">
                    {selectedOrder.items.map((item) => (
                      <div
                        key={item.id}
                        className="space-y-2 rounded-lg border border-slate-200 p-2.5"
                      >
                        <div>
                          <p className="text-xs font-medium text-slate-800">{item.productName}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-mono">{item.sku}</span> · ordered {item.quantity}{" "}
                            · delivered {item.deliveredQty} · returned {item.returnedQty}
                          </p>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-[6rem_1fr]">
                          <label>
                            <span className="field-label">Qty</span>
                            <input
                              name={`qty_${item.id}`}
                              type="number"
                              min={0}
                              max={item.quantity}
                              defaultValue={0}
                              className="input input-sm"
                            />
                          </label>
                          <label>
                            <span className="field-label">Replacement variant</span>
                            <VariantSelect
                              name={`variant_${item.id}`}
                              options={variantOptions}
                              placeholder="Choose replacement"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                  <label>
                    <span className="field-label">Note</span>
                    <input
                      name="note"
                      className="input input-sm"
                      placeholder="Size exchange, colour change…"
                    />
                  </label>
                </ActionForm>
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Exchange register</CardTitle>
          <span className="text-xs text-slate-500">{total} exchange(s)</span>
        </CardHeader>

        {rows.length === 0 ? (
          <EmptyState
            title="No exchanges yet"
            description="Exchanges created from delivered orders appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Exchange</th>
                  <th>Original order</th>
                  <th className="hidden sm:table-cell">Replacement order</th>
                  <th className="text-right">Units</th>
                  <th className="text-right">Price difference</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <p className="font-mono text-xs">{row.exchangeNumber}</p>
                      <p className="text-[11px] text-slate-500">{formatDateTime(row.createdAt)}</p>
                    </td>
                    <td>
                      <Link
                        href={`/orders/${row.originalOrder.id}`}
                        className="link font-mono text-[11px]"
                      >
                        {row.originalOrder.orderNumber}
                      </Link>
                      <p className="text-[11px] text-slate-500">{row.originalOrder.customerName}</p>
                    </td>
                    <td className="hidden sm:table-cell">
                      {row.replacementOrder ? (
                        <>
                          <Link
                            href={`/orders/${row.replacementOrder.id}`}
                            className="link font-mono text-[11px]"
                          >
                            {row.replacementOrder.orderNumber}
                          </Link>
                          <p className="text-[11px] text-slate-500">
                            {row.replacementOrder.status.toLowerCase().replaceAll("_", " ")}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">
                      {row.items.reduce((sum, item) => sum + item.quantity, 0)}
                    </td>
                    <td className="text-right tabular-nums">{formatMoney(row.priceDifference)}</td>
                    <td>
                      <Badge tone={row.status === "FULFILLED" ? "success" : "warning"}>
                        {row.status.toLowerCase()}
                      </Badge>
                    </td>
                    <td>
                      {row.status === "PENDING" && can(context, "exchanges.create") ? (
                        <ActionForm
                          action={fulfilExchangeAction}
                          submitLabel="Fulfil"
                          submitSize="sm"
                          hideSubmit={false}
                        >
                          <input type="hidden" name="exchangeId" value={row.id} />
                        </ActionForm>
                      ) : null}
                    </td>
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
          basePath="/orders/exchanges"
          label="exchanges"
        />
      </Card>
    </div>
  );
}
