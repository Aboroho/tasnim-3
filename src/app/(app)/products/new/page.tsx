import { requireStoreContext } from "@/server/auth/context";
import { productFormOptions } from "@/server/services/catalog";
import { ProductForm } from "@/features/products/product-form";
import { db } from "@/server/db";
import { buildVariantSku } from "@/lib/sku";

export const metadata = { title: "New product" };

export default async function NewProductPage() {
  await requireStoreContext("products.create");
  const options = await productFormOptions();
  const productCount = await db.product.count();
  const suggestedSku = buildVariantSku(`TS${String(productCount + 1).padStart(2, "0")}`, []);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">New product</h1>
        <p className="text-sm text-slate-500">Attributes and variants are generated automatically.</p>
      </div>
      <ProductForm
        attributes={options.attributes}
        categories={options.categories}
        brands={options.brands}
        suggestedSku={suggestedSku}
      />
    </div>
  );
}
