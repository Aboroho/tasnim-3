import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStoreContext } from "@/server/auth/context";
import { variantsForPicker } from "@/server/services/catalog";
import { db } from "@/server/db";
import { BulkOrderForm } from "@/features/orders/bulk-order-form";
import { toDateInputValue } from "@/lib/dates";

export const metadata = { title: "Bulk order entry" };

export default async function BulkOrdersPage() {
  const context = await requireStoreContext("orders.create");
  const [products, channels] = await Promise.all([
    variantsForPicker({ storeId: context.activeStore.id, take: 300 }),
    db.salesChannel.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const variants = products.flatMap((product) =>
    product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      label: variant.attributesText || "Standard variant",
      productName: product.name,
    })),
  );

  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/orders"
          className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Orders
        </Link>
        <h1 className="text-lg font-semibold text-slate-900">Bulk order entry</h1>
        <p className="text-sm text-slate-500">
          One product per row, saved in a single pass — {context.activeStore.name}. Failed rows stay
          on screen with the reason so you can fix and resubmit them.
        </p>
      </div>
      <BulkOrderForm channels={channels} variants={variants} today={toDateInputValue(new Date())} />
    </div>
  );
}
