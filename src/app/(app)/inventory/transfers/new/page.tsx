import { requireStoreContext } from "@/server/auth/context";
import { purchaseVariantOptions } from "@/server/services/purchases";
import { TransferForm } from "@/features/inventory/transfer-form";

export const metadata = { title: "New transfer" };

export default async function NewTransferPage() {
  const context = await requireStoreContext("transfers.create");
  const variants = await purchaseVariantOptions(context.activeStore.id);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">New store transfer</h1>
        <p className="text-sm text-slate-500">
          Stock leaves {context.activeStore.name} when dispatched and enters the destination when
          received.
        </p>
      </div>
      <TransferForm
        fromStoreId={context.activeStore.id}
        stores={context.stores.map((store) => ({ id: store.id, name: store.name }))}
        variants={variants.map((variant) => ({
          id: variant.id,
          sku: variant.sku,
          label: variant.label,
          productName: variant.productName,
          available: variant.available,
        }))}
      />
    </div>
  );
}
