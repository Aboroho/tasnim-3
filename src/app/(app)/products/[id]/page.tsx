import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, ArrowLeft, History } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { productFormOptions, getProductDetail } from "@/server/services/catalog";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { ActionForm } from "@/components/forms/action-form";
import { archiveProductAction, updateProductAction, updateVariantAction } from "@/server/actions/catalog";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";
import { PRODUCT_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Product" };

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("products.view");

  let product: Awaited<ReturnType<typeof getProductDetail>>;
  try {
    product = await getProductDetail(id, context.activeStore.id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [options, movements] = await Promise.all([
    productFormOptions(),
    db.inventoryMovement.findMany({
      where: { variant: { productId: id } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        createdAt: true,
        type: true,
        quantity: true,
        onHandAfter: true,
        note: true,
        store: { select: { name: true } },
        variant: { select: { sku: true } },
      },
    }),
  ]);

  const editable = can(context, "products.update");
  const canEditVariant = can(context, "variants.update");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href="/products" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Products
          </Link>
          <h1 className="truncate text-lg font-semibold text-slate-900">{product.name}</h1>
          <p className="font-mono text-xs text-slate-500">{product.baseSku}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={product.status === "ACTIVE" ? "success" : product.status === "ARCHIVED" ? "muted" : "neutral"}>
            {PRODUCT_STATUS_LABELS[product.status] ?? product.status}
          </Badge>
          {can(context, "products.archive") && product.status !== "ARCHIVED" ? (
            <ActionForm action={archiveProductAction} submitVariant="outline" submitSize="sm" submitLabel="Archive">
              <input type="hidden" name="productId" value={product.id} />
              <span className="sr-only">
                <Archive className="h-4 w-4" /> Archive product
              </span>
            </ActionForm>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Variants &amp; stock</CardTitle>
              <span className="text-xs text-slate-500">{product.variants.length} variant(s)</span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU / attributes</th>
                    <th className="text-right">Price</th>
                    <th className="text-right">Avg cost</th>
                    <th className="text-right">Available</th>
                    <th className="hidden text-right sm:table-cell">Custody</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {product.variants.map((variant) => {
                    const activeBalance = variant.balances.find((balance) => balance.storeId === context.activeStore.id);
                    const available = (activeBalance?.onHand ?? 0) - (activeBalance?.reserved ?? 0);
                    return (
                      <tr key={variant.id}>
                        <td>
                          <p className="font-mono text-xs text-slate-800">{variant.sku}</p>
                          <p className="text-[11px] text-slate-500">{variant.attributesText ?? "—"}</p>
                        </td>
                        <td className="whitespace-nowrap text-right tabular-nums">
                          {formatMoney(variant.price ?? product.defaultPrice)}
                        </td>
                        <td className="whitespace-nowrap text-right tabular-nums text-slate-500">
                          {formatMoney(variant.avgCost)}
                        </td>
                        <td className="text-right tabular-nums">
                          <span className={available > 0 ? "font-medium" : "text-red-600"}>{available}</span>
                        </td>
                        <td className="hidden text-right tabular-nums text-slate-500 sm:table-cell">
                          {activeBalance?.courierCustody ?? 0}
                        </td>
                        <td>
                          <Badge tone={variant.isActive ? "success" : "muted"}>
                            {variant.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canEditVariant ? (
              <div className="border-t border-slate-200 p-3">
                <details className="group">
                  <summary className="cursor-pointer text-sm font-medium text-brand-600 hover:underline">
                    Edit a variant (SKU, price, barcode, image)
                  </summary>
                  <div className="mt-3 space-y-3">
                    {product.variants.map((variant) => (
                      <details key={variant.id} className="rounded-lg border border-slate-200 p-3">
                        <summary className="cursor-pointer text-xs font-medium text-slate-700">
                          <span className="font-mono">{variant.sku}</span> · {variant.attributesText ?? "—"}
                        </summary>
                        <ActionForm
                          action={updateVariantAction}
                          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5 sm:items-end"
                          submitLabel="Save"
                          submitSize="sm"
                        >
                          <input type="hidden" name="variantId" value={variant.id} />
                          <input type="hidden" name="productId" value={product.id} />
                          <div>
                            <label className="field-label">SKU</label>
                            <input name="sku" defaultValue={variant.sku} className="input input-sm font-mono" />
                          </div>
                          <div>
                            <label className="field-label">Price</label>
                            <input
                              name="price"
                              defaultValue={variant.price ? formatMoney(variant.price) : ""}
                              className="input input-sm"
                              inputMode="decimal"
                            />
                          </div>
                          <div>
                            <label className="field-label">Barcode</label>
                            <input name="barcode" defaultValue={variant.barcode ?? ""} className="input input-sm" />
                          </div>
                          <div>
                            <label className="field-label">Image URL</label>
                            <input name="imageUrl" defaultValue={variant.imageUrl ?? ""} className="input input-sm" />
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="flex items-center gap-1.5 text-xs text-slate-600">
                              <input
                                type="checkbox"
                                name="isActive"
                                defaultChecked={variant.isActive}
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              Active
                            </label>
                          </div>
                        </ActionForm>
                      </details>
                    ))}
                  </div>
                </details>
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <History className="h-4 w-4 text-slate-400" /> Inventory history
              </CardTitle>
              <span className="text-xs text-slate-500">Latest 25 movements</span>
            </CardHeader>
            {movements.length === 0 ? (
              <CardBody className="text-sm text-slate-500">No stock movements recorded yet.</CardBody>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Store</th>
                      <th>Variant</th>
                      <th>Type</th>
                      <th className="text-right">Qty</th>
                      <th className="text-right">On hand</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((movement) => (
                      <tr key={movement.id}>
                        <td className="whitespace-nowrap text-xs">{formatDateTime(movement.createdAt)}</td>
                        <td className="text-xs">{movement.store.name}</td>
                        <td className="font-mono text-xs">{movement.variant.sku}</td>
                        <td className="text-xs">{movement.type.replaceAll("_", " ").toLowerCase()}</td>
                        <td className="text-right tabular-nums">{movement.quantity}</td>
                        <td className="text-right tabular-nums">{movement.onHandAfter}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Product details</CardTitle>
            </CardHeader>
            <CardBody>
              {editable ? (
                <ActionForm action={updateProductAction} submitLabel="Save changes" submitSize="sm" className="space-y-3">
                  <input type="hidden" name="productId" value={product.id} />
                  <div>
                    <label className="field-label">Name</label>
                    <input name="name" defaultValue={product.name} className="input" />
                  </div>
                  <div>
                    <label className="field-label">Default price</label>
                    <input name="defaultPrice" defaultValue={formatMoney(product.defaultPrice)} className="input" />
                  </div>
                  <div>
                    <label className="field-label">Category</label>
                    <select name="categoryId" defaultValue={product.categoryId ?? ""} className="input">
                      <option value="">No category</option>
                      {options.categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Brand</label>
                    <select name="brandId" defaultValue={product.brandId ?? ""} className="input">
                      <option value="">No brand</option>
                      {options.brands.map((brand) => (
                        <option key={brand.id} value={brand.id}>
                          {brand.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Status</label>
                    <select name="status" defaultValue={product.status} className="input">
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                      <option value="DRAFT">Draft</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Description</label>
                    <textarea name="description" defaultValue={product.description ?? ""} rows={3} className="input h-auto py-2" />
                  </div>
                </ActionForm>
              ) : (
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Price</dt>
                    <dd className="tabular-nums">{formatMoney(product.defaultPrice)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Category</dt>
                    <dd>{product.category?.name ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Brand</dt>
                    <dd>{product.brand?.name ?? "—"}</dd>
                  </div>
                </dl>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Stock by store</CardTitle>
            </CardHeader>
            <CardBody className="space-y-2">
              {product.variants[0]?.balances.length ? (
                product.variants[0].balances.map((balance) => (
                  <div key={balance.storeId} className="rounded-lg border border-slate-200 p-2 text-xs">
                    <p className="font-medium text-slate-800">{balance.store.name}</p>
                    <p className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-slate-500">
                      <span>On hand</span>
                      <span className="text-right tabular-nums text-slate-800">{balance.onHand}</span>
                      <span>Reserved</span>
                      <span className="text-right tabular-nums text-slate-800">{balance.reserved}</span>
                      <span>Courier custody</span>
                      <span className="text-right tabular-nums text-slate-800">{balance.courierCustody}</span>
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">No stock recorded yet. Receive a purchase to add stock.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
