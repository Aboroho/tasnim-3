"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Loader2, Plus, Trash2 } from "lucide-react";
import { createBulkOrdersAction } from "@/server/actions/orders";
import { FormFeedback } from "@/components/forms/action-form";
import { VariantSelect, type VariantOption } from "@/components/forms/variant-select";

type Channel = { id: string; name: string };

type Row = {
  key: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryArea: string;
  channelId: string;
  variantId: string;
  quantity: string;
  unitPrice: string;
  codAmount: string;
  notes: string;
};

const emptyRow = (channelId: string): Row => ({
  key: Math.random().toString(36).slice(2),
  customerName: "",
  customerPhone: "",
  deliveryAddress: "",
  deliveryArea: "",
  channelId,
  variantId: "",
  quantity: "1",
  unitPrice: "",
  codAmount: "",
  notes: "",
});

export function BulkOrderForm({
  channels,
  variants,
  today,
}: {
  channels: Channel[];
  variants: VariantOption[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(
    (prev: Awaited<ReturnType<typeof createBulkOrdersAction>> | null, formData: FormData) =>
      createBulkOrdersAction(prev as never, formData),
    null,
  );
  const [rows, setRows] = useState<Row[]>(() => [emptyRow(channels[0]?.id ?? ""), emptyRow(channels[0]?.id ?? "")]);
  const [placedAt, setPlacedAt] = useState(today);
  const [failedRows, setFailedRows] = useState<Record<number, string>>({});
  const [createdRows, setCreatedRows] = useState<{ row: number; id: string; orderNumber: string }[]>([]);

  const payload = useMemo(
    () =>
      JSON.stringify(
        rows
          .filter((row) => row.customerName.trim() || row.customerPhone.trim() || row.variantId)
          .map((row) => ({
            customerName: row.customerName,
            customerPhone: row.customerPhone,
            deliveryAddress: row.deliveryAddress,
            deliveryArea: row.deliveryArea || null,
            channelId: row.channelId,
            placedAt,
            items: [
              {
                variantId: row.variantId,
                quantity: Number(row.quantity) || 0,
                unitPrice: row.unitPrice || "0",
                lineDiscount: "0",
              },
            ],
            codAmount: row.codAmount || null,
            notes: row.notes || null,
          })),
      ),
    [placedAt, rows],
  );

  useEffect(() => {
    if (!state?.ok || !state.data) return;
    setCreatedRows(state.data.created);
    setFailedRows(Object.fromEntries(state.data.failed.map((entry) => [entry.row, entry.message])));
    const failedIndexes = new Set(state.data.failed.map((entry) => entry.row - 1));
    const submitted = rows.filter((row) => row.customerName.trim() || row.customerPhone.trim() || row.variantId);
    const keep = submitted.filter((_, index) => failedIndexes.has(index));
    setRows(keep.length > 0 ? keep : [emptyRow(channels[0]?.id ?? "")]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const downloadTemplate = () => {
    const header = "customerName,customerPhone,deliveryAddress,deliveryArea,channel,sku,quantity,unitPrice,codAmount,notes\n";
    const example = `Ayesha Rahman,01711000000,House 12 Road 5 Dhanmondi,Dhanmondi,${channels[0]?.name ?? "Facebook"},${variants[0]?.sku ?? "TS08-BLACK-36"},1,,,,\n`;
    const blob = new Blob([header + example], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "bulk-orders-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="payload" value={payload} />

      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className="field-label">Order date</span>
            <input type="date" value={placedAt} onChange={(event) => setPlacedAt(event.target.value)} className="input input-sm" />
          </label>
          <p className="pb-1.5 text-xs text-slate-500">{rows.length} row(s) · one product per row</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> CSV template
          </button>
          <button
            type="button"
            onClick={() => setRows((current) => [...current, emptyRow(channels[0]?.id ?? "")])}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add row
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {rows.map((row, index) => {
          const failure = failedRows[index + 1];
          return (
            <div
              key={row.key}
              className={
                failure
                  ? "rounded-xl border border-red-300 bg-red-50/40 p-3"
                  : "rounded-xl border border-slate-200 bg-white p-3"
              }
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Row {index + 1}</span>
                <button
                  type="button"
                  onClick={() => setRows((current) => (current.length === 1 ? current : current.filter((entry) => entry.key !== row.key)))}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  aria-label={`Remove row ${index + 1}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label>
                  <span className="field-label">Customer *</span>
                  <input
                    value={row.customerName}
                    onChange={(event) => update(row.key, { customerName: event.target.value })}
                    className="input input-sm"
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span className="field-label">Phone *</span>
                  <input
                    value={row.customerPhone}
                    onChange={(event) => update(row.key, { customerPhone: event.target.value })}
                    className="input input-sm"
                    inputMode="tel"
                    autoComplete="off"
                  />
                </label>
                <label className="sm:col-span-2">
                  <span className="field-label">Address *</span>
                  <input
                    value={row.deliveryAddress}
                    onChange={(event) => update(row.key, { deliveryAddress: event.target.value })}
                    className="input input-sm"
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span className="field-label">Area</span>
                  <input
                    value={row.deliveryArea}
                    onChange={(event) => update(row.key, { deliveryArea: event.target.value })}
                    className="input input-sm"
                  />
                </label>
                <label>
                  <span className="field-label">Channel *</span>
                  <select
                    value={row.channelId}
                    onChange={(event) => update(row.key, { channelId: event.target.value })}
                    className="input input-sm"
                  >
                    <option value="">Select…</option>
                    {channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        {channel.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className="field-label">Product variant *</span>
                  <VariantSelect
                    name={`variant_${row.key}`}
                    options={variants}
                    value={row.variantId}
                    onChange={(value) => update(row.key, { variantId: value })}
                    showAvailable={false}
                    placeholder="Search SKU or product…"
                  />
                </label>
                <label>
                  <span className="field-label">Qty</span>
                  <input
                    type="number"
                    min={1}
                    value={row.quantity}
                    onChange={(event) => update(row.key, { quantity: event.target.value })}
                    className="input input-sm"
                  />
                </label>
                <label>
                  <span className="field-label">Unit price</span>
                  <input
                    value={row.unitPrice}
                    onChange={(event) => update(row.key, { unitPrice: event.target.value })}
                    className="input input-sm"
                    placeholder="Variant price"
                    inputMode="decimal"
                  />
                </label>
                <label>
                  <span className="field-label">COD</span>
                  <input
                    value={row.codAmount}
                    onChange={(event) => update(row.key, { codAmount: event.target.value })}
                    className="input input-sm"
                    placeholder="Auto"
                    inputMode="decimal"
                  />
                </label>
                <label>
                  <span className="field-label">Note</span>
                  <input
                    value={row.notes}
                    onChange={(event) => update(row.key, { notes: event.target.value })}
                    className="input input-sm"
                  />
                </label>
              </div>
              {failure ? <p className="mt-2 text-xs text-red-700">{failure}</p> : null}
            </div>
          );
        })}
      </div>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/95 px-1 py-3 backdrop-blur">
        <FormFeedback state={state} />
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Create {rows.length} order(s)
        </button>
      </div>

      {createdRows.length > 0 ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <p className="font-medium">Created orders</p>
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {createdRows.map((created) => (
              <li key={created.id}>
                <Link href={`/orders/${created.id}`} className="link font-mono">
                  {created.orderNumber}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
