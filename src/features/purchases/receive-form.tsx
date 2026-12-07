"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { receivePurchaseAction } from "@/server/actions/purchases";
import { FormFeedback } from "@/components/forms/action-form";

export type ReceiveLine = {
  id: string;
  sku: string;
  productName: string;
  attributesText: string | null;
  orderedQty: number;
  receivedQty: number;
  unitCost: string;
  allocatedCost: string;
};

export function ReceivePurchaseForm({ purchaseId, lines }: { purchaseId: string; lines: ReceiveLine[] }) {
  const [state, formAction, pending] = useActionState(receivePurchaseAction, null);
  const [values, setValues] = useState<Record<string, { quantity: string; note: string }>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, { quantity: "", note: "" }])),
  );
  const [note, setNote] = useState("");

  const payload = useMemo(
    () =>
      JSON.stringify({
        note: note || null,
        lines: lines.map((line) => ({
          purchaseItemId: line.id,
          quantity: Number(values[line.id]?.quantity || 0),
          discrepancyNote: values[line.id]?.note || null,
        })),
      }),
    [lines, note, values],
  );

  const totalUnits = Object.values(values).reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="purchaseId" value={purchaseId} />
      <input type="hidden" name="payload" value={payload} />

      <div className="space-y-2">
        {lines.map((line) => {
          const remaining = Math.max(0, line.orderedQty - line.receivedQty);
          const entry = values[line.id]!;
          const landedUnit =
            line.unitCost && line.allocatedCost
              ? (Number(line.unitCost) + Number(line.allocatedCost) / Math.max(1, line.orderedQty)).toFixed(2)
              : line.unitCost;
          return (
            <div key={line.id} className="rounded-lg border border-slate-200 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="text-xs font-medium text-slate-800">
                  {line.productName}
                  {line.attributesText ? ` · ${line.attributesText}` : ""}
                </p>
                <p className="font-mono text-[11px] text-slate-500">{line.sku}</p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Ordered {line.orderedQty} · received {line.receivedQty} ·{" "}
                <strong className="text-slate-700">{remaining} outstanding</strong> · landed ≈ {landedUnit}/unit
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-[7rem_1fr]">
                <label>
                  <span className="field-label">Receive now</span>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    value={entry.quantity}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [line.id]: { ...current[line.id]!, quantity: event.target.value },
                      }))
                    }
                    className="input input-sm"
                    placeholder="0"
                    disabled={remaining === 0}
                  />
                </label>
                <label>
                  <span className="field-label">Discrepancy note</span>
                  <input
                    value={entry.note}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [line.id]: { ...current[line.id]!, note: event.target.value },
                      }))
                    }
                    className="input input-sm"
                    placeholder="Short shipment, damaged carton…"
                    disabled={remaining === 0}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <label>
        <span className="field-label">Receipt note</span>
        <input value={note} onChange={(event) => setNote(event.target.value)} className="input input-sm" />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{totalUnits} unit(s) in this receipt</p>
        <div className="flex flex-col items-end gap-1">
          <button
            type="submit"
            disabled={pending || totalUnits <= 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Receive stock
          </button>
          <FormFeedback state={state} />
        </div>
      </div>
    </form>
  );
}
