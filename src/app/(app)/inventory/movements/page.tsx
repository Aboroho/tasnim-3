import { requireStoreContext } from "@/server/auth/context";
import { inventoryMovementsReport } from "@/server/services/reports";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { endOfDhakaDay, formatDateTime, startOfDhakaDay } from "@/lib/dates";

export const metadata = { title: "Inventory movements" };

const TYPES = [
  "PURCHASE_RECEIPT",
  "SALE_RESERVE",
  "SALE_RELEASE",
  "SALE_DISPATCH",
  "RETURN_IN_PROGRESS",
  "RETURN_RECEIPT",
  "RETURN_REJECT",
  "ADJUSTMENT",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "INITIAL_STOCK",
];

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("inventory.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);

  const { rows, total } = await inventoryMovementsReport({
    storeId: context.activeStore.id,
    type: firstParam(params.type),
    from: startOfDhakaDay(firstParam(params.from)),
    to: endOfDhakaDay(firstParam(params.to)),
    page,
    pageSize,
  });

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Inventory movements</h1>
        <p className="text-sm text-slate-500">Immutable stock history for {context.activeStore.name}</p>
      </div>

      <div className="card">
        <div className="border-b border-slate-200 p-3">
          <ListFilters
            fields={[
              {
                type: "select",
                name: "type",
                label: "Type",
                options: TYPES.map((type) => ({ value: type, label: type.replaceAll("_", " ").toLowerCase() })),
              },
              { type: "date", name: "from", label: "From" },
              { type: "date", name: "to", label: "To" },
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No movements in this period" />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Product / SKU</th>
                  <th>Type</th>
                  <th className="text-right">Qty</th>
                  <th className="hidden text-right sm:table-cell">On hand</th>
                  <th className="hidden text-right sm:table-cell">Reserved</th>
                  <th className="hidden md:table-cell">Reference</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap text-xs">{formatDateTime(row.createdAt)}</td>
                    <td>
                      <p className="text-sm text-slate-800">{row.variant.product.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{row.variant.sku}</p>
                    </td>
                    <td>
                      <Badge tone={row.onHandDelta > 0 ? "success" : row.onHandDelta < 0 ? "danger" : "info"}>
                        {row.type.replaceAll("_", " ").toLowerCase()}
                      </Badge>
                    </td>
                    <td className="text-right tabular-nums">
                      {row.onHandDelta !== 0 ? `${row.onHandDelta > 0 ? "+" : ""}${row.onHandDelta}` : "—"}
                      {row.reservedDelta !== 0 ? (
                        <span className="ml-1 text-[11px] text-amber-600">
                          ({row.reservedDelta > 0 ? "+" : ""}
                          {row.reservedDelta} reserved)
                        </span>
                      ) : null}
                    </td>
                    <td className="hidden text-right tabular-nums sm:table-cell">{row.onHandAfter}</td>
                    <td className="hidden text-right tabular-nums sm:table-cell">{row.reservedAfter ?? "—"}</td>
                    <td className="hidden text-xs text-slate-500 md:table-cell">
                      {row.note ?? row.referenceType}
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
          basePath="/inventory/movements"
          label="movements"
        />
      </div>
    </div>
  );
}
