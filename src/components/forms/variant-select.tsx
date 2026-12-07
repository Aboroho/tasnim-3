"use client";

import { useMemo, useState } from "react";

export type VariantOption = {
  id: string;
  sku: string;
  label: string;
  productName?: string;
  available?: number;
};

function baseProductName(option: VariantOption): string {
  return option.productName || option.label.split(" — ")[0] || "Products";
}

/** A two-step native picker: choose the base product, then its exact variant. */
export function VariantSelect({
  options,
  name = "variantId",
  value,
  onChange,
  required,
  id,
  placeholder = "Select a variant…",
  showAvailable = true,
}: {
  options: VariantOption[];
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  id?: string;
  placeholder?: string;
  showAvailable?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [internal, setInternal] = useState(value ?? "");
  const [chosenProduct, setChosenProduct] = useState("");
  const selectedValue = value ?? internal;
  const selectedOption = options.find((option) => option.id === selectedValue);
  const productName = selectedOption ? baseProductName(selectedOption) : chosenProduct;

  const productNames = useMemo(
    () => Array.from(new Set(options.map(baseProductName))).sort((a, b) => a.localeCompare(b)),
    [options],
  );
  const filteredVariants = useMemo(() => {
    const term = search.trim().toLowerCase();
    return options.filter((option) => {
      if (baseProductName(option) !== productName) return false;
      if (!term) return true;
      return (
        option.sku.toLowerCase().includes(term) ||
        option.label.toLowerCase().includes(term) ||
        baseProductName(option).toLowerCase().includes(term)
      );
    });
  }, [options, productName, search]);

  return (
    <div className="space-y-1.5">
      <select
        aria-label="Select base product"
        value={productName}
        onChange={(event) => {
          setChosenProduct(event.target.value);
          setSearch("");
          setInternal("");
          onChange?.("");
        }}
        className="input input-sm"
      >
        <option value="">Select a base product…</option>
        {productNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={
          productName ? "Filter this product’s variants…" : "Choose a base product first"
        }
        className="input input-sm"
        autoComplete="off"
        aria-label="Filter product variants"
        disabled={!productName}
      />
      <select
        id={id}
        name={name}
        required={required}
        value={selectedValue}
        disabled={!productName}
        onChange={(event) => {
          setInternal(event.target.value);
          onChange?.(event.target.value);
        }}
        className="input"
      >
        <option value="">{placeholder}</option>
        {filteredVariants.map((option) => (
          <option key={option.id} value={option.id}>
            {option.sku} · {option.label}
            {showAvailable && option.available !== undefined
              ? ` (${option.available} available)`
              : ""}
          </option>
        ))}
      </select>
      {productName && filteredVariants.length === 0 ? (
        <p className="text-xs text-slate-500">No variants match that search.</p>
      ) : null}
    </div>
  );
}
