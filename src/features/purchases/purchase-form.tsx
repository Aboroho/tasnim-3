"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { createPurchaseAction } from "@/server/actions/purchases";
import { FormFeedback } from "@/components/forms/action-form";
import { VariantSelect, type VariantOption } from "@/components/forms/variant-select";
import { formatPaisa, parseAmountToPaisa } from "@/lib/money-format";

export type PurchaseVariantOption = VariantOption & { avgCost: string };

type Line = { key: string; variantId: string; orderedQty: string; unitCost: string };
type Cost = {
  key: string;
  label: string;
  amount: string;
  type: "DIRECT" | "SHARED";
  allocationMethod: "BY_VALUE" | "BY_QUANTITY" | "EQUAL";
  includeInValuation: boolean;
};

const newLine = (): Line => ({
  key: Math.random().toString(36).slice(2),
  variantId: "",
  orderedQty: "1",
  unitCost: "",
});
const newCost = (): Cost => ({
  key: Math.random().toString(36).slice(2),
  label: "",
  amount: "",
  type: "SHARED",
  allocationMethod: "BY_VALUE",
  includeInValuation: true,
});

export function PurchaseForm({
  suppliers,
  variants,
  today,
}: {
  suppliers: { id: string; name: string; phone: string | null }[];
  variants: PurchaseVariantOption[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(createPurchaseAction, null);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);
  const [costs, setCosts] = useState<Cost[]>([]);

  const payload = useMemo(
    () =>
      JSON.stringify({
        supplierId,
        purchaseDate,
        notes: notes || null,
        items: lines.map((line) => ({
          variantId: line.variantId,
          orderedQty: Number(line.orderedQty) || 0,
          unitCost: line.unitCost,
        })),
        additionalCosts: costs
          .filter((cost) => cost.label.trim() && cost.amount.trim())
          .map((cost) => ({
            label: cost.label,
            amount: cost.amount,
            type: cost.type,
            allocationMethod: cost.allocationMethod,
            includeInValuation: cost.includeInValuation,
          })),
      }),
    [costs, lines, notes, purchaseDate, supplierId],
  );

  const totals = useMemo(() => {
    const subtotal = lines.reduce(
      (sum, line) =>
        sum + (parseAmountToPaisa(line.unitCost) ?? 0) * (Number(line.orderedQty) || 0),
      0,
    );
    const additional = costs.reduce(
      (sum, cost) => (cost.includeInValuation ? sum + (parseAmountToPaisa(cost.amount) ?? 0) : sum),
      0,
    );
    const units = lines.reduce((sum, line) => sum + (Number(line.orderedQty) || 0), 0);
    return { subtotal, additional, landed: subtotal + additional, units };
  }, [costs, lines]);

  const updateLine = (key: string, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const updateCost = (key: string, patch: Partial<Cost>) =>
    setCosts((current) => current.map((cost) => (cost.key === key ? { ...cost, ...patch } : cost)));
  const lineGroups = Array.from(
    lines.reduce((groups, line) => {
      const name =
        variants.find((entry) => entry.id === line.variantId)?.productName ??
        "Choose a base product";
      const group = groups.get(name) ?? [];
      group.push(line);
      groups.set(name, group);
      return groups;
    }, new Map<string, Line[]>()),
  );

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="payload" value={payload} />

      <section className="card card-pad grid gap-3 sm:grid-cols-3">
        <label>
          <span className="field-label">Supplier *</span>
          <select
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            className="input"
            required
          >
            <option value="">Select a supplier…</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
                {supplier.phone ? ` · ${supplier.phone}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="field-label">Purchase date *</span>
          <input
            type="date"
            value={purchaseDate}
            onChange={(event) => setPurchaseDate(event.target.value)}
            className="input"
            required
          />
        </label>
        <label>
          <span className="field-label">Notes</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="input"
            placeholder="Container, invoice ref…"
          />
        </label>
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Products</h2>
            <p className="text-xs text-slate-500">
              Costs enter inventory at weighted average (WAC) when received.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLines((current) => [...current, newLine()])}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Line
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {lineGroups.map(([productName, groupLines]) => (
            <section key={productName}>
              <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                {productName}{" "}
                <span className="font-normal text-slate-500">
                  · {groupLines.length} variant line(s)
                </span>
              </div>
              {groupLines.map((line) => {
                const index = lines.findIndex((entry) => entry.key === line.key);
                const option = variants.find((entry) => entry.id === line.variantId);
                return (
                  <div key={line.key} className="space-y-2 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Line {index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setLines((current) =>
                            current.length === 1
                              ? current
                              : current.filter((entry) => entry.key !== line.key),
                          )
                        }
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                        aria-label={`Remove line ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[1fr_7rem_9rem]">
                      <div>
                        <span className="field-label">Variant</span>
                        <VariantSelect
                          name={`variant_${line.key}`}
                          options={variants}
                          value={line.variantId}
                          onChange={(value) => {
                            const chosen = variants.find((entry) => entry.id === value);
                            updateLine(line.key, {
                              variantId: value,
                              unitCost: line.unitCost || (chosen ? String(chosen.avgCost) : ""),
                            });
                          }}
                          showAvailable={false}
                        />
                      </div>
                      <label>
                        <span className="field-label">Qty</span>
                        <input
                          type="number"
                          min={1}
                          value={line.orderedQty}
                          onChange={(event) =>
                            updateLine(line.key, { orderedQty: event.target.value })
                          }
                          className="input"
                        />
                      </label>
                      <label>
                        <span className="field-label">Unit cost</span>
                        <input
                          value={line.unitCost}
                          onChange={(event) =>
                            updateLine(line.key, { unitCost: event.target.value })
                          }
                          className="input"
                          inputMode="decimal"
                          placeholder={option ? String(option.avgCost) : "0.00"}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Additional costs</h2>
            <p className="text-xs text-slate-500">
              Freight, customs, duty — allocated across lines and folded into WAC.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCosts((current) => [...current, newCost()])}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Cost
          </button>
        </div>

        {costs.length === 0 ? (
          <p className="px-4 py-4 text-xs text-slate-500">
            No additional costs. Landed cost equals the line totals.
          </p>
        ) : (
          <div className="space-y-2 p-3">
            {costs.map((cost, index) => (
              <div
                key={cost.key}
                className="grid gap-2 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-2 lg:grid-cols-6"
              >
                <label className="lg:col-span-2">
                  <span className="field-label">Label {index + 1}</span>
                  <input
                    value={cost.label}
                    onChange={(event) => updateCost(cost.key, { label: event.target.value })}
                    className="input input-sm"
                    placeholder="Freight"
                  />
                </label>
                <label>
                  <span className="field-label">Amount</span>
                  <input
                    value={cost.amount}
                    onChange={(event) => updateCost(cost.key, { amount: event.target.value })}
                    className="input input-sm"
                    inputMode="decimal"
                  />
                </label>
                <label>
                  <span className="field-label">Type</span>
                  <select
                    value={cost.type}
                    onChange={(event) =>
                      updateCost(cost.key, { type: event.target.value as Cost["type"] })
                    }
                    className="input input-sm"
                  >
                    <option value="SHARED">Shared</option>
                    <option value="DIRECT">Direct</option>
                  </select>
                </label>
                <label>
                  <span className="field-label">Allocate by</span>
                  <select
                    value={cost.allocationMethod}
                    onChange={(event) =>
                      updateCost(cost.key, {
                        allocationMethod: event.target.value as Cost["allocationMethod"],
                      })
                    }
                    className="input input-sm"
                    disabled={cost.type === "DIRECT"}
                  >
                    <option value="BY_VALUE">Value</option>
                    <option value="BY_QUANTITY">Quantity</option>
                    <option value="EQUAL">Equal</option>
                  </select>
                </label>
                <div className="flex items-end gap-2">
                  <label className="inline-flex items-center gap-1.5 pb-2 text-[11px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={cost.includeInValuation}
                      onChange={(event) =>
                        updateCost(cost.key, { includeInValuation: event.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    In valuation
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setCosts((current) => current.filter((entry) => entry.key !== cost.key))
                    }
                    className="mb-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                    aria-label="Remove cost"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 text-xs text-slate-600">
          <p>
            {totals.units} unit(s) · goods{" "}
            <span className="tabular-nums">{formatPaisa(totals.subtotal)}</span> · additional{" "}
            <span className="tabular-nums">{formatPaisa(totals.additional)}</span>
          </p>
          <p className="text-sm font-semibold text-slate-900">
            Landed cost <span className="tabular-nums">{formatPaisa(totals.landed)}</span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button
            type="submit"
            disabled={pending || lines.every((line) => !line.variantId)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save draft purchase
          </button>
          <FormFeedback state={state} />
        </div>
      </div>
    </form>
  );
}
