import { requireStoreContext } from "@/server/auth/context";
import { variantsForPicker } from "@/server/services/catalog";
import { db } from "@/server/db";
import { OrderForm } from "@/features/orders/order-form";
import type { PickerProduct } from "@/features/orders/product-picker";
import { toDateInputValue } from "@/lib/dates";

export const metadata = { title: "Create order" };

export default async function NewOrderPage() {
  const context = await requireStoreContext("orders.create");
  const [products, channels] = await Promise.all([
    variantsForPicker({ storeId: context.activeStore.id, take: 300 }),
    db.salesChannel.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  const pickerProducts: PickerProduct[] = products.map((product) => ({
    id: product.id,
    name: product.name,
    categoryName: product.category?.name ?? null,
    imageUrl: product.images[0]?.url ?? null,
    basePrice: product.defaultPrice.toString(),
    attributes: product.attributes.map((attribute) => ({
      id: attribute.attributeId,
      name: attribute.attribute.name,
      values: attribute.values.map((value) => ({
        id: value.attributeValueId,
        value: value.attributeValue.value,
      })),
    })),
    variants: product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      price: (variant.price ?? product.defaultPrice).toString(),
      imageUrl: variant.imageUrl,
      attributesText: variant.attributesText ?? "",
      available: variant.available,
      valueIds: variant.attributeValues.map((value) => value.attributeValueId),
    })),
  }));

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Create order</h1>
        <p className="text-sm text-slate-500">
          Store: {context.activeStore.name} · stock is reserved immediately and never oversold.
        </p>
      </div>
      <OrderForm
        products={pickerProducts}
        channels={channels}
        today={toDateInputValue(new Date())}
        initialChannelId={channels[0]?.id ?? ""}
        initialShipping=""
      />
    </div>
  );
}
