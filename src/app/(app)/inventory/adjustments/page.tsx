import { requireStoreContext } from "@/server/auth/context";
import { db } from "@/server/db";
import { purchaseVariantOptions } from "@/server/services/purchases";
import { adjustStockAction } from "@/server/actions/inventory";
import { ActionForm } from "@/components/forms/action-form";
import { VariantSelect } from "@/components/forms/variant-select";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/dates";

export const metadata = { title: "Stock adjustments" };

export default async function AdjustmentsPage() {
  const context = await requireStoreContext("adjustments.create");
  const [variants, recent] = await Promise.all([
    purchaseVariantOptions(context.activeStore.id),
    db.stockAdjustment.findMany({
      where: { storeId: context.activeStore.id },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        createdAt: true,
        type: true,
        quantity: true,
        reason: true,
        balanceAfter: true,
        note: true,
        variant: { select: { sku: true, product: { select: { name: true } } } },
      },
    }),
  ]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Stock adjustment</h1>
        <p className="text-sm text-slate-500">
          Adjustments are auditable. Use a negative quantity to reduce stock; damaged goods should
          be recorded through returns inspection.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New adjustment</CardTitle>
          </CardHeader>
          <CardBody>
            {variants.length === 0 ? (
              <p className="text-sm text-slate-500">
                No variants exist yet. Create a product first.
              </p>
            ) : (
              <ActionForm action={adjustStockAction} submitLabel="Record adjustment">
                <div>
                  <label className="field-label">Variant *</label>
                  <VariantSelect
                    options={variants.map((variant) => ({
                      id: variant.id,
                      sku: variant.sku,
                      label: variant.label,
                      productName: variant.productName,
                      available: variant.available,
                    }))}
                    required
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="quantity">
                    Quantity (negative to reduce) *
                  </label>
                  <input
                    id="quantity"
                    name="quantity"
                    type="number"
                    step={1}
                    required
                    className="input"
                    placeholder="-2"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="reason">
                    Reason *
                  </label>
                  <input
                    id="reason"
                    name="reason"
                    required
                    className="input"
                    placeholder="Stock count correction, damaged in store, sample given…"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="note">
                    Note
                  </label>
                  <textarea id="note" name="note" rows={2} className="input h-auto py-2" />
                </div>
              </ActionForm>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent adjustments</CardTitle>
          </CardHeader>
          {recent.length === 0 ? (
            <CardBody className="text-sm text-slate-500">No adjustments yet.</CardBody>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((adjustment) => (
                <li key={adjustment.id} className="px-4 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-medium text-slate-800">
                      {adjustment.variant.product.name} · {adjustment.variant.sku}
                    </span>
                    <span
                      className={`tabular-nums font-semibold ${
                        adjustment.type === "INCREASE" ? "text-emerald-600" : "text-red-600"
                      }`}
                    >
                      {adjustment.type === "INCREASE" ? "+" : "-"}
                      {adjustment.quantity}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {adjustment.reason} · {formatDateTime(adjustment.createdAt)} · on hand now{" "}
                    {adjustment.balanceAfter}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
