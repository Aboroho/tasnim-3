import Link from "next/link";
import { ChevronDown, Package, Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listProducts, productFormOptions } from "@/server/services/catalog";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/money";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { PRODUCT_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Products" };

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("products.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);

  const [{ rows, total }, options] = await Promise.all([
    listProducts({
      search: firstParam(params.q),
      status: firstParam(params.status),
      categoryId: firstParam(params.category),
      page,
      pageSize,
      storeId: context.activeStore.id,
    }),
    productFormOptions(),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Products</h1>
          <p className="text-sm text-slate-500">
            Catalog is business-wide · stock shown for {context.activeStore.name}
          </p>
        </div>
        {can(context, "products.create") ? (
          <Link
            href="/products/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" /> New product
          </Link>
        ) : null}
      </div>

      <div className="card">
        <div className="border-b border-slate-200 p-3">
          <ListFilters
            fields={[
              { type: "search", name: "q", placeholder: "Search name, base SKU or variant SKU…" },
              {
                type: "select",
                name: "status",
                label: "Status",
                options: Object.entries(PRODUCT_STATUS_LABELS).map(([value, label]) => ({
                  value,
                  label,
                })),
              },
              {
                type: "select",
                name: "category",
                label: "Category",
                options: options.categories.map((category) => ({
                  value: category.id,
                  label: category.name,
                })),
              },
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No products found"
            description="Adjust the filters, or create a product with its variants."
            action={
              can(context, "products.create") ? (
                <Link href="/products/new" className="link text-sm">
                  Create product
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Base SKU</th>
                  <th className="hidden sm:table-cell">Category</th>
                  <th className="text-right">Price</th>
                  <th className="text-center">Variants</th>
                  <th className="text-right">Stock</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((product) => {
                  const totalOnHand = product.variants.reduce(
                    (sum, variant) => sum + (variant.balances[0]?.onHand ?? 0),
                    0,
                  );
                  const totalAvailable = product.variants.reduce(
                    (sum, variant) =>
                      sum +
                      ((variant.balances[0]?.onHand ?? 0) - (variant.balances[0]?.reserved ?? 0)),
                    0,
                  );
                  return (
                    <ProductRow
                      key={product.id}
                      product={product}
                      totalOnHand={totalOnHand}
                      totalAvailable={totalAvailable}
                    />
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
          basePath="/products"
          label="products"
        />
      </div>
    </div>
  );
}

type ProductRowData = {
  id: string;
  name: string;
  baseSku: string;
  status: "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";
  defaultPrice: { toString(): string };
  category: { name: string } | null;
  brand: { name: string } | null;
  images: { url: string }[];
  variants: {
    id: string;
    sku: string;
    price: { toString(): string } | null;
    isActive: boolean;
    attributesText: string | null;
    imageUrl: string | null;
    balances: { onHand: number; reserved: number; courierCustody: number }[];
  }[];
};

function ProductRow({
  product,
  totalOnHand,
  totalAvailable,
}: {
  product: ProductRowData;
  totalOnHand: number;
  totalAvailable: number;
}) {
  return (
    <>
      <tr className="align-top">
        <td>
          <div className="flex items-center gap-2">
            {product.images[0]?.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={product.images[0].url}
                alt=""
                className="h-9 w-9 rounded-md border border-slate-200 object-cover"
                loading="lazy"
              />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-md bg-slate-100 text-slate-400">
                <Package className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              <Link href={`/products/${product.id}`} className="link block max-w-[16rem] truncate">
                {product.name}
              </Link>
              <p className="text-[11px] text-slate-500">
                {product.category?.name ?? "Uncategorised"}
              </p>
            </div>
          </div>
        </td>
        <td className="font-mono text-xs">{product.baseSku}</td>
        <td className="hidden text-xs sm:table-cell">{product.brand?.name ?? "—"}</td>
        <td className="whitespace-nowrap text-right tabular-nums">
          {formatMoney(product.defaultPrice)}
        </td>
        <td className="text-center">
          <details className="group inline-block text-left">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-100">
              {product.variants.length}{" "}
              <ChevronDown className="h-3 w-3 transition group-open:rotate-180" />
            </summary>
            <div className="absolute z-20 mt-1 w-[min(22rem,80vw)] rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase text-slate-400">
                    <th className="py-1">SKU</th>
                    <th>Attributes</th>
                    <th className="text-right">Price</th>
                    <th className="text-right">Avail.</th>
                  </tr>
                </thead>
                <tbody>
                  {product.variants.map((variant) => (
                    <tr key={variant.id} className="border-t border-slate-100">
                      <td className="py-1 font-mono">{variant.sku}</td>
                      <td className="text-slate-600">{variant.attributesText ?? "—"}</td>
                      <td className="text-right tabular-nums">
                        {formatMoney(variant.price ?? product.defaultPrice)}
                      </td>
                      <td className="text-right tabular-nums">
                        {(variant.balances[0]?.onHand ?? 0) - (variant.balances[0]?.reserved ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Link
                href={`/products/${product.id}`}
                className="mt-1 block text-[11px] text-brand-600 hover:underline"
              >
                Open product
              </Link>
            </div>
          </details>
        </td>
        <td className="whitespace-nowrap text-right tabular-nums">
          <span className="font-medium text-slate-800">{totalOnHand}</span>
          <span className="ml-1 text-[11px] text-slate-400">({totalAvailable} avail.)</span>
        </td>
        <td>
          <Badge
            tone={
              product.status === "ACTIVE"
                ? "success"
                : product.status === "ARCHIVED"
                  ? "muted"
                  : "neutral"
            }
          >
            {PRODUCT_STATUS_LABELS[product.status] ?? product.status}
          </Badge>
        </td>
      </tr>
    </>
  );
}
