"use client";

import { useMemo, useState } from "react";
import { Check, ImageOff, Minus, Plus, Search, ShoppingBag } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { formatAmount } from "@/lib/money-format";

export type PickerVariant = {
  id: string;
  sku: string;
  price: string;
  imageUrl: string | null;
  attributesText: string;
  available: number;
  valueIds: string[];
};

export type PickerProduct = {
  id: string;
  name: string;
  categoryName: string | null;
  imageUrl: string | null;
  basePrice: string;
  attributes: { id: string; name: string; values: { id: string; value: string }[] }[];
  variants: PickerVariant[];
};

export type PickedItem = {
  variantId: string;
  sku: string;
  productName: string;
  attributesText: string;
  imageUrl: string | null;
  unitPrice: string;
  quantity: number;
  lineDiscount: string;
  available: number;
};

export function ProductPicker({
  open,
  onClose,
  products,
  selectedVariantIds,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  products: PickerProduct[];
  selectedVariantIds: string[];
  onAdd: (item: PickedItem) => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [inStockOnly, setInStockOnly] = useState(true);
  const [activeProduct, setActiveProduct] = useState<PickerProduct | null>(null);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");

  const categories = useMemo(
    () => Array.from(new Set(products.map((product) => product.categoryName).filter(Boolean))) as string[],
    [products],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      if (category && product.categoryName !== category) return false;
      if (inStockOnly && !product.variants.some((variant) => variant.available > 0)) return false;
      if (!term) return true;
      return (
        product.name.toLowerCase().includes(term) ||
        product.variants.some((variant) => variant.sku.toLowerCase().includes(term))
      );
    });
  }, [category, inStockOnly, products, search]);

  const resolvedVariant = useMemo(() => {
    if (!activeProduct) return null;
    const selectedIds = Object.values(selection).filter(Boolean);
    return (
      activeProduct.variants.find(
        (variant) =>
          variant.valueIds.length === selectedIds.length &&
          variant.valueIds.every((valueId) => selectedIds.includes(valueId)),
      ) ?? null
    );
  }, [activeProduct, selection]);

  const resetDetail = () => {
    setActiveProduct(null);
    setSelection({});
    setQuantity(1);
    setPrice("");
  };

  const pickAttribute = (attributeId: string, valueId: string) => {
    setSelection((current) => {
      const next = { ...current };
      if (next[attributeId] === valueId) delete next[attributeId];
      else next[attributeId] = valueId;
      return next;
    });
  };

  const chosen = resolvedVariant;
  const alreadyAdded = chosen ? selectedVariantIds.includes(chosen.id) : false;
  const canAdd = Boolean(chosen && chosen.available >= quantity && !alreadyAdded && quantity > 0);

  return (
    <Modal
      open={open}
      onClose={() => {
        resetDetail();
        onClose();
      }}
      title={activeProduct ? activeProduct.name : "Select products"}
      description={
        activeProduct
          ? "Choose the attribute values to resolve one variant."
          : "Search the catalog, then choose attributes to find the exact variant."
      }
      size={activeProduct ? "lg" : "xl"}
      footer={
        activeProduct ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={resetDetail}
              className="text-xs text-slate-500 hover:underline"
            >
              ← Back to products
            </button>
            {chosen ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  Qty
                  <span className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
                    <button
                      type="button"
                      className="px-2 py-1.5 text-slate-500"
                      onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, chosen.available)}
                      value={quantity}
                      onChange={(event) => setQuantity(Math.max(1, Number(event.target.value) || 1))}
                      className="w-12 border-x border-slate-200 px-1 py-1 text-center text-sm outline-none"
                      aria-label="Quantity"
                    />
                    <button
                      type="button"
                      className="px-2 py-1.5 text-slate-500"
                      onClick={() => setQuantity((value) => Math.min(Math.max(1, chosen.available), value + 1))}
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  Price
                  <input
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    placeholder={formatAmount(chosen.price)}
                    inputMode="decimal"
                    className="h-8 w-24 rounded-lg border border-slate-300 px-2 text-sm"
                    aria-label="Unit price"
                  />
                </label>
                <button
                  type="button"
                  disabled={!canAdd}
                  onClick={() => {
                    if (!chosen || !activeProduct) return;
                    onAdd({
                      variantId: chosen.id,
                      sku: chosen.sku,
                      productName: activeProduct.name,
                      attributesText: chosen.attributesText,
                      imageUrl: chosen.imageUrl ?? activeProduct.imageUrl,
                      unitPrice: price || chosen.price,
                      quantity,
                      lineDiscount: "0",
                      available: chosen.available,
                    });
                    resetDetail();
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {alreadyAdded ? "Already in order" : chosen.available < quantity ? "Not enough stock" : "Add to order"}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-slate-500">{filtered.length} product(s) shown</p>
        )
      }
    >
      {!activeProduct ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search product or SKU…"
                className="input pl-8"
                autoComplete="off"
              />
            </div>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="input input-sm w-auto">
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(event) => setInStockOnly(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              In stock only
            </label>
          </div>

          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No products match that search.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((product) => {
                const available = product.variants.reduce((sum, variant) => sum + Math.max(0, variant.available), 0);
                const cheapest = product.variants.reduce(
                  (min, variant) => (Number(variant.price) < Number(min) ? variant.price : min),
                  product.variants[0]?.price ?? product.basePrice,
                );
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => {
                      setActiveProduct(product);
                      setSelection({});
                      setQuantity(1);
                      setPrice("");
                    }}
                    className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-brand-300 hover:shadow-md"
                  >
                    <div className="relative aspect-square w-full bg-slate-100">
                      {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="grid h-full w-full place-items-center text-slate-300">
                          <ImageOff className="h-6 w-6" />
                        </span>
                      )}
                      <span
                        className={cn(
                          "absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                          available > 0 ? "bg-white/90 text-slate-700" : "bg-red-600 text-white",
                        )}
                      >
                        {available > 0 ? `${available} available` : "Out of stock"}
                      </span>
                    </div>
                    <div className="space-y-0.5 p-2">
                      <p className="line-clamp-2 text-xs font-medium text-slate-800">{product.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {product.categoryName ?? "—"} · {product.variants.length} variant(s)
                      </p>
                      <p className="text-xs font-semibold tabular-nums text-slate-900">{formatAmount(cheapest)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-3">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-slate-100">
              {activeProduct.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={activeProduct.imageUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center text-slate-300">
                  <ShoppingBag className="h-6 w-6" />
                </span>
              )}
            </div>
            <div className="min-w-0 text-xs text-slate-600">
              <p className="text-sm font-medium text-slate-900">{activeProduct.name}</p>
              <p>{activeProduct.categoryName ?? "Uncategorised"}</p>
              <p className="mt-1">{activeProduct.variants.length} variant(s) available</p>
            </div>
          </div>

          <div className="space-y-3">
            {activeProduct.attributes.map((attribute) => {
              const values = attribute.values.filter((value) =>
                activeProduct.variants.some((variant) => variant.valueIds.includes(value.id)),
              );
              if (values.length === 0) return null;
              return (
                <div key={attribute.id}>
                  <p className="mb-1 text-xs font-medium text-slate-600">{attribute.name}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {values.map((value) => {
                      const active = selection[attribute.id] === value.id;
                      const variantForValue = activeProduct.variants.find(
                        (variant) =>
                          variant.valueIds.includes(value.id) &&
                          Object.entries(selection).every(
                            ([otherAttribute, otherValue]) =>
                              otherAttribute === attribute.id || variant.valueIds.includes(otherValue),
                          ),
                      );
                      const disabled = !variantForValue || variantForValue.available <= 0;
                      return (
                        <button
                          key={value.id}
                          type="button"
                          onClick={() => pickAttribute(attribute.id, value.id)}
                          aria-pressed={active}
                          className={cn(
                            "inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-medium transition",
                            active
                              ? "border-brand-500 bg-brand-50 text-brand-700"
                              : "border-slate-300 bg-white text-slate-700 hover:border-slate-400",
                            disabled && !active && "opacity-40",
                          )}
                        >
                          {active ? <Check className="h-3 w-3" /> : null}
                          {value.value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {chosen ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-mono text-slate-800">{chosen.sku}</p>
              <p className="text-slate-600">{chosen.attributesText || "—"}</p>
              <p className="mt-1 flex items-center gap-3">
                <span>
                  Price <strong className="tabular-nums">{formatAmount(chosen.price)}</strong>
                </span>
                <span>
                  Available{" "}
                  <strong className={chosen.available > 0 ? "text-emerald-700" : "text-red-600"}>
                    {chosen.available}
                  </strong>
                </span>
              </p>
              {alreadyAdded ? (
                <p className="mt-1 text-amber-700">This variant is already in the order.</p>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {Object.keys(selection).length === 0
                ? "Pick a value for each attribute."
                : "That combination does not exist. Change a value to continue."}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
