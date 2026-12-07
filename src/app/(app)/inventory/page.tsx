import Link from "next/link";
import { Boxes, ChevronDown, Package, Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { inventoryProductBalanceReport } from "@/server/services/reports";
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

  const { rows, total } = await inventoryProductBalanceReport({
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
          <ListFilters
            fields={[{ type: "search", name: "q", placeholder: "Search product or SKU…" }]}
          >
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
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="data-table min-w-[680px] table-fixed">
                <colgroup>
                  <col className="w-[34%]" />
                  <col className="w-[18%]" />
                  <col className="w-[16%]" />
                  <col className="w-[16%]" />
                  <col className="w-[16%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th>Base product</th>
                    <th>Base SKU / Category</th>
                    <th className="text-right">On hand</th>
                    <th className="text-right">Reserved</th>
                    <th className="text-right">Available</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((product) => {
                    const totals = product.variants.reduce(
                      (sum, variant) => {
                        const balance = variant.balances[0];
                        return {
                          onHand: sum.onHand + (balance?.onHand ?? 0),
                          reserved: sum.reserved + (balance?.reserved ?? 0),
                        };
                      },
                      { onHand: 0, reserved: 0 },
                    );
                    return (
                      <ProductInventoryRow
                        key={product.id}
                        product={product}
                        onHand={totals.onHand}
                        reserved={totals.reserved}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2 p-3 md:hidden">
              {rows.map((product) => {
                const totals = product.variants.reduce(
                  (sum, variant) => {
                    const balance = variant.balances[0];
                    return {
                      onHand: sum.onHand + (balance?.onHand ?? 0),
                      reserved: sum.reserved + (balance?.reserved ?? 0),
                    };
                  },
                  { onHand: 0, reserved: 0 },
                );
                return (
                  <ProductInventoryCard
                    key={product.id}
                    product={product}
                    onHand={totals.onHand}
                    reserved={totals.reserved}
                  />
                );
              })}
            </div>
          </>
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          searchParams={params}
          basePath="/inventory"
          label="products"
        />
      </div>
    </div>
  );
}

type InventoryProduct = Awaited<ReturnType<typeof inventoryProductBalanceReport>>["rows"][number];

function ProductInventoryRow({
  product,
  onHand,
  reserved,
}: {
  product: InventoryProduct;
  onHand: number;
  reserved: number;
}) {
  const available = onHand - reserved;
  return (
    <>
      <tr>
        <td>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2">
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
              {product.images[0]?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.images[0].url}
                  alt=""
                  className="h-9 w-9 shrink-0 rounded-md border border-slate-200 object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-400">
                  <Package className="h-4 w-4" />
                </span>
              )}
              <span className="min-w-0 truncate text-sm font-semibold text-slate-900">
                {product.name}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {product.variants.length} variants
              </span>
              <div className="mt-2 hidden w-[min(64rem,70vw)] overflow-x-auto rounded-lg border border-slate-200 bg-white p-2 shadow-sm group-open:block">
                <table className="data-table table-fixed text-xs">
                  <thead>
                    <tr>
                      <th>Variant SKU / Attributes</th>
                      <th className="text-right">On hand</th>
                      <th className="text-right">Reserved</th>
                      <th className="text-right">Available</th>
                      <th className="text-right">Custody</th>
                      <th className="text-right">In transit</th>
                      <th className="text-right">Returning</th>
                      <th className="text-right">Damaged</th>
                      <th className="text-right">Stock value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.variants.map((variant) => {
                      const balance = variant.balances[0];
                      const qty = balance?.onHand ?? 0;
                      const reservedQty = balance?.reserved ?? 0;
                      return (
                        <tr key={variant.id}>
                          <td>
                            <div className="flex items-center gap-2">
                              {variant.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={variant.imageUrl}
                                  alt=""
                                  className="h-8 w-8 shrink-0 rounded border border-slate-200 object-cover"
                                  loading="lazy"
                                />
                              ) : null}
                              <span className="font-mono text-[11px]">{variant.sku}</span>
                              <span className="text-slate-500">
                                {variant.attributesText ?? "—"}
                              </span>
                            </div>
                          </td>
                          <td className="text-right tabular-nums">{qty}</td>
                          <td className="text-right tabular-nums">{reservedQty}</td>
                          <td className="text-right tabular-nums">{qty - reservedQty}</td>
                          <td className="text-right tabular-nums">
                            {balance?.courierCustody ?? 0}
                          </td>
                          <td className="text-right tabular-nums">
                            {balance?.transferInTransit ?? 0}
                          </td>
                          <td className="text-right tabular-nums">
                            {balance?.returnInProgress ?? 0}
                          </td>
                          <td className="text-right tabular-nums">{balance?.damaged ?? 0}</td>
                          <td className="text-right tabular-nums">
                            {formatMoney(Number(variant.avgCost) * qty)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </summary>
          </details>
        </td>
        <td>
          <p className="font-mono text-xs">{product.baseSku}</p>
          <p className="truncate text-[11px] text-slate-500">
            {product.category?.name ?? "Uncategorised"}
          </p>
        </td>
        <td className="text-right tabular-nums">{onHand}</td>
        <td className="text-right tabular-nums text-amber-700">{reserved}</td>
        <td
          className={`text-right font-semibold tabular-nums ${available <= 0 ? "text-red-600" : "text-slate-900"}`}
        >
          {available}
        </td>
      </tr>
    </>
  );
}

function ProductInventoryCard({
  product,
  onHand,
  reserved,
}: {
  product: InventoryProduct;
  onHand: number;
  reserved: number;
}) {
  const available = onHand - reserved;
  return (
    <details className="group rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2">
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
        {product.images[0]?.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.images[0].url}
            alt=""
            className="h-10 w-10 shrink-0 rounded-md border border-slate-200 object-cover"
            loading="lazy"
          />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-400">
            <Package className="h-4 w-4" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">
            {product.name}
          </span>
          <span className="block truncate font-mono text-[11px] text-slate-500">
            {product.baseSku} · {product.category?.name ?? "Uncategorised"}
          </span>
        </span>
        <span className="shrink-0 text-[11px] text-slate-500">
          {product.variants.length} variants
        </span>
      </summary>
      <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center text-xs">
        <p>
          <span className="block text-slate-500">On hand</span>
          <strong className="tabular-nums">{onHand}</strong>
        </p>
        <p>
          <span className="block text-slate-500">Reserved</span>
          <strong className="tabular-nums text-amber-700">{reserved}</strong>
        </p>
        <p>
          <span className="block text-slate-500">Available</span>
          <strong className={`tabular-nums ${available <= 0 ? "text-red-600" : "text-slate-900"}`}>
            {available}
          </strong>
        </p>
      </div>
      <div className="mt-2 space-y-2">
        {product.variants.map((variant) => {
          const balance = variant.balances[0];
          const qty = balance?.onHand ?? 0;
          const reservedQty = balance?.reserved ?? 0;
          return (
            <article key={variant.id} className="rounded-lg border border-slate-100 p-2">
              <div className="flex items-center gap-2">
                {variant.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={variant.imageUrl}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded border border-slate-200 object-cover"
                    loading="lazy"
                  />
                ) : null}
                <p className="min-w-0">
                  <span className="block truncate font-mono text-xs text-slate-800">
                    {variant.sku}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {variant.attributesText ?? "—"}
                  </span>
                </p>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[10px]">
                <p>
                  <span className="block text-slate-400">On hand</span>
                  <strong>{qty}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Reserved</span>
                  <strong>{reservedQty}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Available</span>
                  <strong>{qty - reservedQty}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Custody</span>
                  <strong>{balance?.courierCustody ?? 0}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Transit</span>
                  <strong>{balance?.transferInTransit ?? 0}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Returning</span>
                  <strong>{balance?.returnInProgress ?? 0}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Damaged</span>
                  <strong>{balance?.damaged ?? 0}</strong>
                </p>
                <p>
                  <span className="block text-slate-400">Stock value</span>
                  <strong>{formatMoney(Number(variant.avgCost) * qty)}</strong>
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </details>
  );
}
