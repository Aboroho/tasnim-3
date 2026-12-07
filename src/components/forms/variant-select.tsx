"use client";

import { useMemo, useState } from "react";

export type VariantOption = {
  id: string;
  sku: string;
  label: string;
  available?: number;
};

/** Searchable native select — no extra dependency, keyboard friendly on mobile. */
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

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return options;
    return options.filter(
      (option) =>
        option.sku.toLowerCase().includes(term) || option.label.toLowerCase().includes(term),
    );
  }, [options, search]);

  const selectedValue = value ?? internal;

  return (
    <div className="space-y-1">
      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Filter variants…"
        className="input input-sm"
        autoComplete="off"
        aria-label="Filter variants"
      />
      <select
        id={id}
        name={name}
        required={required}
        value={selectedValue}
        onChange={(event) => {
          setInternal(event.target.value);
          onChange?.(event.target.value);
        }}
        className="input"
        size={filtered.length > 12 ? 8 : undefined}
      >
        <option value="">{placeholder}</option>
        {filtered.map((option) => (
          <option key={option.id} value={option.id}>
            {option.sku} · {option.label}
            {showAvailable && option.available !== undefined ? ` (${option.available} available)` : ""}
          </option>
        ))}
      </select>
      {filtered.length === 0 ? <p className="text-xs text-slate-500">No variants match that search.</p> : null}
    </div>
  );
}
