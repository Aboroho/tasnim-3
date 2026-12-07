import Link from "next/link";
import { Boxes, Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { inventoryBalanceReport } from "@/server/services/reports";
import { getSettingNumber } from "@/server/services/dashboard";
import { SETTING_KEYS } from "@/lib/settings";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Inventory" };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("inventory.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const threshold = await getSettingNumber(SETTING_KEYS.lowStockThreshold, 5);

  const { rows, total } = await inventoryBalanceReport({
    storeId: context.activeStore.id,
    search: firstParam(params.q),
    lowOnly: firstParam(params.low) === "1",
    threshold,
    page,
    pageSize,
  });

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Inventory</h1>
          <p className="text-sm text-slate-500">{context.activeStore.name} · stock by variant</p>
        </div>
        <div className="flex gap-2">
          {can(context, "transfers.create") ? (
            <Link
              href="/inventory/transfers/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Transfer stock
            </Link>
          ) : null}
          {can(context, "adjustments.create") ? (
            <Link
              href="/inventory/adjustments"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" /> Adjust stock
            </Link>
          ) : null}
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <ListFilters fields={[{ type: "search", name: "q", placeholder: "Search product or SKU…" }]}>
            <Link
              href={`/inventory?low=${firstParam(params.low) === "1" ? "0" : "1"}`}
              className={`inline-flex h-8 items-center rounded-md border px-2 text-xs font-medium ${
                firstParam(params.low) === "1"
                  ? "border-amber-300 bg-amber-50 text-amber-700"
                  : "border-slate-300 bg-white text-slate-600"
              }`}
            >
              Low stock only
            </Link>
          </ListFilters>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="No stock records"
            description="Receive a purchase or record an adjustment to create stock."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product / SKU</th>
                  <th className="text-right">On hand</th>
                  <th className="text-right">Reserved</th>
                  <th className="text-right">Available</th>
                  <th className="hidden text-right sm:table-cell">Custody</th>
                  <th className="hidden text-right md:table-cell">In transit</th>
                  <th className="hidden text-right md:table-cell">Returning</th>
                  <th className="hidden text-right sm:table-cell">Damaged</th>
                  <th className="hidden text-right md:table-cell">Stock value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const available = row.onHand - row.reserved;
                  return (
                    <tr key={`${row.store.name}-${row.variant.id}`}>
                      <td>
                        <p className="text-sm font-medium text-slate-800">{row.variant.product.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {row.variant.sku}
                          {row.variant.attributesText ? ` · ${row.variant.attributesText}` : ""}
                        </p>
                      </td>
                      <td className="text-right tabular-nums">{row.onHand}</td>
                      <td className="text-right tabular-nums text-amber-700">{row.reserved}</td>
                      <td className="text-right tabular-nums">
                        <span className={available <= 0 ? "font-semibold text-red-600" : "font-semibold text-slate-900"}>
                          {available}
                        </span>
                      </td>
                      <td className="hidden text-right tabular-nums text-slate-600 sm:table-cell">{row.courierCustody}</td>
                      <td className="hidden text-right tabular-nums text-slate-600 md:table-cell">{row.transferInTransit}</td>
                      <td className="hidden text-right tabular-nums text-slate-600 md:table-cell">{row.returnInProgress}</td>
                      <td className="hidden text-right tabular-nums text-slate-600 sm:table-cell">{row.damaged}</td>
                      <td className="hidden text-right tabular-nums text-slate-600 md:table-cell">
                        {formatMoney(Number(row.variant.avgCost) * row.onHand)}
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
          basePath="/inventory"
          label="variants"
        />
      </div>
    </div>
  );
}
