"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { createTransferAction } from "@/server/actions/inventory";
import { VariantSelect, type VariantOption } from "@/components/forms/variant-select";

type Row = { key: number; variantId: string; quantity: string };

export function TransferForm({
  fromStoreId,
  stores,
  variants,
}: {
  fromStoreId: string;
  stores: { id: string; name: string }[];
  variants: VariantOption[];
}) {
  const [state, formAction, pending] = useActionState(createTransferAction, null);
  const [toStoreId, setToStoreId] = useState(
    stores.find((store) => store.id !== fromStoreId)?.id ?? "",
  );
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([{ key: 1, variantId: "", quantity: "1" }]);
  const [nextKey, setNextKey] = useState(2);

  const payload = useMemo(
    () =>
      JSON.stringify({
        fromStoreId,
        toStoreId,
        note: note || null,
        items: rows
          .filter((row) => row.variantId && Number(row.quantity) > 0)
          .map((row) => ({ variantId: row.variantId, quantity: Number(row.quantity) })),
      }),
    [fromStoreId, note, rows, toStoreId],
  );

  const updateRow = (key: number, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const rowGroups = Array.from(
    rows.reduce((groups, row) => {
      const name =
        variants.find((variant) => variant.id === row.variantId)?.productName ??
        "Choose a base product";
      const group = groups.get(name) ?? [];
      group.push(row);
      groups.set(name, group);
      return groups;
    }, new Map<string, Row[]>()),
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="payload" value={payload} />

      {state && !state.ok ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="card card-pad grid gap-3 sm:grid-cols-2">
        <div>
          <p className="field-label">From store</p>
          <p className="input flex items-center bg-slate-50 text-slate-600">
            {stores.find((store) => store.id === fromStoreId)?.name ?? "Active store"}
          </p>
        </div>
        <div>
          <label className="field-label" htmlFor="toStoreId">
            To store *
          </label>
          <select
            id="toStoreId"
            value={toStoreId}
            onChange={(event) => setToStoreId(event.target.value)}
            className="input"
            required
          >
            <option value="">Select destination…</option>
            {stores
              .filter((store) => store.id !== fromStoreId)
              .map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="field-label" htmlFor="note">
            Note
          </label>
          <input
            id="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="input"
          />
        </div>
      </div>

      <div className="card">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Items</h2>
          <button
            type="button"
            onClick={() => {
              setRows((current) => [...current, { key: nextKey, variantId: "", quantity: "1" }]);
              setNextKey((value) => value + 1);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
          >
            <Plus className="h-3.5 w-3.5" /> Add item
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {rowGroups.map(([productName, groupRows]) => (
            <section key={productName}>
              <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                {productName}{" "}
                <span className="font-normal text-slate-500">· {groupRows.length} variant(s)</span>
              </div>
              <div className="space-y-2 p-3">
                {groupRows.map((row) => (
                  <div
                    key={row.key}
                    className="grid gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1fr_6rem_2rem]"
                  >
                    <VariantSelect
                      options={variants}
                      value={row.variantId}
                      onChange={(value) => updateRow(row.key, { variantId: value })}
                      showAvailable
                    />
                    <div>
                      <label className="field-label">Qty</label>
                      <input
                        type="number"
                        min={1}
                        value={row.quantity}
                        onChange={(event) => updateRow(row.key, { quantity: event.target.value })}
                        className="input"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRows((current) => current.filter((entry) => entry.key !== row.key))
                      }
                      className="self-end rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      aria-label="Remove item"
                      disabled={rows.length === 1}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Link
          href="/inventory/transfers"
          className="inline-flex h-9 items-center px-2 text-sm text-slate-600 hover:underline"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={pending || !toStoreId}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Create transfer
        </button>
      </div>
    </form>
  );
}
