import Link from "next/link";
import { Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listPurchases, purchaseStats, supplierOptions } from "@/server/services/purchases";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PURCHASE_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Purchases" };

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("purchases.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const status = firstParam(params.status);
  const supplierId = firstParam(params.supplier);

  const [{ rows, total }, stats, suppliers] = await Promise.all([
    listPurchases({
      storeId: context.activeStore.id,
      search: firstParam(params.q),
      status,
      supplierId,
      page,
      pageSize,
    }),
    purchaseStats(context.activeStore.id),
    supplierOptions(),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Purchases</h1>
          <p className="text-sm text-slate-500">
            Import orders, landed costs and partial receiving for {context.activeStore.name}
          </p>
        </div>
        {can(context, "purchases.create") ? (
          <Link
            href="/purchases/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" /> New purchase
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Confirmed, awaiting stock" value={stats.pending} />
        <StatCard label="Partially received" value={stats.partial} />
        <StatCard label="Purchase orders" value={total} />
        <StatCard label="Active store" value={context.activeStore.name} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Purchase orders</CardTitle>
        </CardHeader>
        <div className="border-b border-slate-200 p-3">
          <ListFilters
            fields={[
              { type: "search", name: "q", placeholder: "PO number or supplier…" },
              {
                type: "select",
                name: "status",
                label: "Status",
                options: Object.entries(PURCHASE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
              },
              {
                type: "select",
                name: "supplier",
                label: "Supplier",
                options: suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name })),
              },
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No purchases yet"
            description="Create a purchase order, confirm it, then receive stock partially or in full."
            action={
              can(context, "purchases.create") ? (
                <Link href="/purchases/new" className="link text-sm">
                  New purchase
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>PO</th>
                  <th>Supplier</th>
                  <th className="hidden sm:table-cell">Date</th>
                  <th>Status</th>
                  <th className="text-right">Landed cost</th>
                  <th className="hidden md:table-cell text-right">Received</th>
                  <th className="hidden lg:table-cell">Last receipt</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const ordered = row.items.reduce((sum, item) => sum + item.orderedQty, 0);
                  const received = row.items.reduce((sum, item) => sum + item.receivedQty, 0);
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/purchases/${row.id}`} className="link font-mono text-xs">
                          {row.purchaseNumber}
                        </Link>
                      </td>
                      <td className="max-w-[12rem] truncate text-sm text-slate-700">{row.supplier.name}</td>
                      <td className="hidden text-xs text-slate-600 sm:table-cell">{formatDate(row.purchaseDate)}</td>
                      <td>
                        <Badge
                          tone={
                            row.status === "RECEIVED"
                              ? "success"
                              : row.status === "PARTIALLY_RECEIVED"
                                ? "warning"
                                : row.status === "CANCELLED"
                                  ? "danger"
                                  : "neutral"
                          }
                        >
                          {PURCHASE_STATUS_LABELS[row.status] ?? row.status}
                        </Badge>
                      </td>
                      <td className="text-right tabular-nums">{formatMoney(row.landedCostTotal)}</td>
                      <td className="hidden text-right text-xs tabular-nums text-slate-600 md:table-cell">
                        {received}/{ordered}
                      </td>
                      <td className="hidden text-xs text-slate-600 lg:table-cell">
                        {row.receipts[0] ? (
                          <>
                            {row.receipts[0].receiptNumber}
                            <span className="block text-[11px] text-slate-400">{formatDateTime(row.receipts[0].receivedAt)}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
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
          basePath="/purchases"
          label="purchases"
        />
      </Card>
    </div>
  );
}
