"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import { createProductAction } from "@/server/actions/catalog";
import { generateVariantCombinations } from "@/lib/variants";
import { formatAmount } from "@/lib/money-format";
import { cn } from "@/lib/utils";

type AttributeOption = {
  id: string;
  name: string;
  values: { id: string; value: string }[];
};

type VariantOverride = { sku: string; price: string; removed: boolean };

export function ProductForm({
  attributes,
  categories,
  brands,
  suggestedSku,
}: {
  attributes: AttributeOption[];
  categories: { id: string; name: string }[];
  brands: { id: string; name: string }[];
  suggestedSku: string;
}) {
  const [state, formAction, pending] = useActionState(createProductAction, null);
  const [name, setName] = useState("");
  const [baseSku, setBaseSku] = useState(suggestedSku);
  const [defaultPrice, setDefaultPrice] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [status, setStatus] = useState<"DRAFT" | "ACTIVE">("ACTIVE");
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [overrides, setOverrides] = useState<Record<string, VariantOverride>>({});

  const attributeSelections = useMemo(
    () =>
      attributes
        .filter((attribute) => (selected[attribute.id]?.length ?? 0) > 0)
        .map((attribute) => ({
          attributeId: attribute.id,
          attributeName: attribute.name,
          values: attribute.values.filter((value) => selected[attribute.id]?.includes(value.id)),
        })),
    [attributes, selected],
  );

  const combinations = useMemo(
    () => generateVariantCombinations(baseSku || "SKU", attributeSelections),
    [baseSku, attributeSelections],
  );

  const activeCombinations = combinations.filter((combination) => !overrides[combination.signature]?.removed);

  const payload = useMemo(() => {
    const cleanedOverrides = Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => !value.removed),
    );
    return JSON.stringify({
      name,
      baseSku,
      defaultPrice: defaultPrice || "0",
      categoryId: categoryId || null,
      brandId: brandId || null,
      description: description || null,
      imageUrl: imageUrl || null,
      status,
      attributes: attributeSelections.map((attribute) => ({
        attributeId: attribute.attributeId,
        attributeName: attribute.attributeName,
        values: attribute.values.map((value) => ({ id: value.id, value: value.value })),
      })),
      variants: combinations
        .filter((combination) => !overrides[combination.signature]?.removed)
        .map((combination) => ({
          valueIds: combination.valueIds,
          sku: (cleanedOverrides as Record<string, VariantOverride>)[combination.signature]?.sku || combination.sku,
          price:
            (cleanedOverrides as Record<string, VariantOverride>)[combination.signature]?.price || null,
        })),
    });
  }, [
    attributeSelections,
    baseSku,
    brandId,
    categoryId,
    combinations,
    defaultPrice,
    description,
    imageUrl,
    name,
    overrides,
    status,
  ]);

  const toggleValue = (attributeId: string, valueId: string) => {
    setSelected((current) => {
      const values = current[attributeId] ?? [];
      return {
        ...current,
        [attributeId]: values.includes(valueId)
          ? values.filter((value) => value !== valueId)
          : [...values, valueId],
      };
    });
  };

  const setOverride = (signature: string, patch: Partial<VariantOverride>) => {
    setOverrides((current) => ({
      ...current,
      [signature]: {
        sku: current[signature]?.sku ?? "",
        price: current[signature]?.price ?? "",
        removed: current[signature]?.removed ?? false,
        ...patch,
      },
    }));
  };

  const errorFor = (field: string) => (state && !state.ok ? state.fieldErrors?.[field]?.[0] : undefined);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="payload" value={payload} />

      {state && !state.ok ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="card card-pad space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="name">
              Product name *
            </label>
            <input
              id="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              className="input"
              placeholder="TS-08 Heel"
            />
            {errorFor("name") ? <p className="mt-1 text-xs text-red-600">{errorFor("name")}</p> : null}
          </div>

          <div>
            <label className="field-label" htmlFor="baseSku">
              Base SKU *
            </label>
            <input
              id="baseSku"
              value={baseSku}
              onChange={(event) => setBaseSku(event.target.value.toUpperCase())}
              required
              className="input font-mono"
              placeholder="TS08"
            />
            <p className="mt-1 text-xs text-slate-500">Variant SKUs are built from this, e.g. TS08-BLACK-36.</p>
          </div>

          <div>
            <label className="field-label" htmlFor="defaultPrice">
              Default selling price (BDT) *
            </label>
            <input
              id="defaultPrice"
              value={defaultPrice}
              onChange={(event) => setDefaultPrice(event.target.value)}
              inputMode="decimal"
              required
              className="input"
              placeholder="1450"
            />
            {errorFor("defaultPrice") ? <p className="mt-1 text-xs text-red-600">{errorFor("defaultPrice")}</p> : null}
          </div>

          <div>
            <label className="field-label" htmlFor="categoryId">
              Category
            </label>
            <select id="categoryId" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="input">
              <option value="">No category</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="brandId">
              Brand
            </label>
            <select id="brandId" value={brandId} onChange={(event) => setBrandId(event.target.value)} className="input">
              <option value="">No brand</option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="status">
              Status
            </label>
            <select
              id="status"
              value={status}
              onChange={(event) => setStatus(event.target.value as "DRAFT" | "ACTIVE")}
              className="input"
            >
              <option value="ACTIVE">Active (sellable)</option>
              <option value="DRAFT">Draft (hidden from orders)</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="imageUrl">
              Primary image
            </label>
            <div className="flex gap-1.5">
              <input
                id="imageUrl"
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
                className="input"
                placeholder="https://… or upload"
              />
              <label className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                {uploadingImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Upload"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  className="sr-only"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setUploadingImage(true);
                    setImageError(null);
                    try {
                      const body = new FormData();
                      body.append("file", file);
                      const response = await fetch("/api/files", { method: "POST", body });
                      const payload = (await response.json()) as { url?: string; error?: string };
                      if (!response.ok || !payload.url) throw new Error(payload.error ?? "Upload failed.");
                      setImageUrl(payload.url);
                    } catch (error) {
                      setImageError(error instanceof Error ? error.message : "Upload failed.");
                    } finally {
                      setUploadingImage(false);
                      event.target.value = "";
                    }
                  }}
                />
              </label>
            </div>
            {imageError ? <p className="mt-1 text-xs text-red-600">{imageError}</p> : null}
            {imageUrl ? (
              <div className="mt-1.5 flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl} alt="Product preview" className="h-14 w-14 rounded-md border border-slate-200 object-cover" />
                <button type="button" onClick={() => setImageUrl("")} className="text-[11px] text-slate-500 hover:underline">
                  Remove
                </button>
              </div>
            ) : null}
          </div>

          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="description">
              Description
            </label>
            <textarea
              id="description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              className="input h-auto py-2"
            />
          </div>
        </div>
      </div>

      <div className="card card-pad space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Attributes</h2>
          <p className="text-xs text-slate-500">
            Pick the values this product comes in. All combinations are generated below and you can remove any of them.
          </p>
        </div>

        <div className="space-y-3">
          {attributes.map((attribute) => (
            <div key={attribute.id}>
              <p className="mb-1 text-xs font-medium text-slate-600">{attribute.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {attribute.values.map((value) => {
                  const active = selected[attribute.id]?.includes(value.id);
                  return (
                    <button
                      key={value.id}
                      type="button"
                      onClick={() => toggleValue(attribute.id, value.id)}
                      aria-pressed={active}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition",
                        active
                          ? "border-brand-500 bg-brand-50 text-brand-700"
                          : "border-slate-300 bg-white text-slate-600 hover:border-slate-400",
                      )}
                    >
                      {value.value}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Variants</h2>
            <p className="text-xs text-slate-500">
              {activeCombinations.length} of {combinations.length} combination(s) kept
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
            <Wand2 className="h-3 w-3" /> auto-generated
          </span>
        </div>

        {combinations.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">
            Select at least one attribute value to generate variants.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Attributes</th>
                  <th>SKU</th>
                  <th>Price (BDT)</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {combinations.map((combination) => {
                  const override = overrides[combination.signature];
                  const removed = override?.removed;
                  return (
                    <tr key={combination.signature || "default"} className={cn(removed && "opacity-40")}>
                      <td className="font-medium text-slate-700">{combination.attributesText || "Default"}</td>
                      <td>
                        <input
                          value={override?.sku ?? ""}
                          onChange={(event) => setOverride(combination.signature, { sku: event.target.value.toUpperCase() })}
                          placeholder={combination.sku}
                          className="input input-sm w-40 font-mono"
                          disabled={removed}
                        />
                      </td>
                      <td>
                        <input
                          value={override?.price ?? ""}
                          onChange={(event) => setOverride(combination.signature, { price: event.target.value })}
                          placeholder={defaultPrice ? formatAmount(defaultPrice, 0) : "—"}
                          inputMode="decimal"
                          className="input input-sm w-24"
                          disabled={removed}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setOverride(combination.signature, { removed: !removed })}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                          aria-label={removed ? "Restore variant" : "Remove variant"}
                          title={removed ? "Restore" : "Remove"}
                        >
                          {removed ? <Plus className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 flex items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <Link href="/products" className="text-sm text-slate-600 hover:underline">
          Cancel
        </Link>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Create product
        </button>
      </div>
    </form>
  );
}
