import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStoreContext } from "@/server/auth/context";
import { purchaseVariantOptions, supplierOptions } from "@/server/services/purchases";
import { ActionForm } from "@/components/forms/action-form";
import { createSupplierAction } from "@/server/actions/purchases";
import { PurchaseForm, type PurchaseVariantOption } from "@/features/purchases/purchase-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { toDateInputValue } from "@/lib/dates";

export const metadata = { title: "New purchase" };

export default async function NewPurchasePage() {
  const context = await requireStoreContext("purchases.create");
  const [suppliers, variants] = await Promise.all([
    supplierOptions(),
    purchaseVariantOptions(context.activeStore.id),
  ]);

  const options: PurchaseVariantOption[] = variants.map((variant) => ({
    id: variant.id,
    sku: variant.sku,
    label: variant.label,
    productName: variant.productName,
    avgCost: variant.avgCost.toString(),
  }));

  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/purchases"
          className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Purchases
        </Link>
        <h1 className="text-lg font-semibold text-slate-900">New purchase</h1>
        <p className="text-sm text-slate-500">
          Stock enters inventory only at receiving, at the landed cost per unit. Nothing is posted
          on save.
        </p>
      </div>

      {suppliers.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Add your first supplier</CardTitle>
          </CardHeader>
          <CardBody>
            <ActionForm
              action={createSupplierAction}
              submitLabel="Save supplier"
              resetOnSuccess
              className="grid gap-2 sm:grid-cols-2"
            >
              <label>
                <span className="field-label">Name *</span>
                <input name="name" className="input" required />
              </label>
              <label>
                <span className="field-label">Contact person</span>
                <input name="contactName" className="input" />
              </label>
              <label>
                <span className="field-label">Phone</span>
                <input name="phone" className="input" />
              </label>
              <label>
                <span className="field-label">Country</span>
                <input name="country" className="input" defaultValue="China" />
              </label>
              <label className="sm:col-span-2">
                <span className="field-label">Address</span>
                <input name="address" className="input" />
              </label>
            </ActionForm>
          </CardBody>
        </Card>
      ) : (
        <>
          <PurchaseForm
            suppliers={suppliers.map((supplier) => ({
              id: supplier.id,
              name: supplier.name,
              phone: supplier.phone,
            }))}
            variants={options}
            today={toDateInputValue(new Date())}
          />

          <details className="card card-pad">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              Add another supplier
            </summary>
            <ActionForm
              action={createSupplierAction}
              submitLabel="Save supplier"
              resetOnSuccess
              className="mt-3 grid gap-2 sm:grid-cols-2"
            >
              <label>
                <span className="field-label">Name *</span>
                <input name="name" className="input" required />
              </label>
              <label>
                <span className="field-label">Phone</span>
                <input name="phone" className="input" />
              </label>
              <label>
                <span className="field-label">Contact person</span>
                <input name="contactName" className="input" />
              </label>
              <label>
                <span className="field-label">Country</span>
                <input name="country" className="input" defaultValue="China" />
              </label>
            </ActionForm>
          </details>
        </>
      )}
    </div>
  );
}
