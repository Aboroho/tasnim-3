"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { FormFeedback } from "@/components/forms/action-form";
import { inspectReturnAction } from "@/server/actions/returns";

export type InspectLine = {
  id: string;
  sku: string;
  productName: string;
  attributesText: string | null;
  quantity: number;
  alreadyInspected: boolean;
};

export function ReturnInspectForm({ returnId, lines }: { returnId: string; lines: InspectLine[] }) {
  const [state, formAction, pending] = useActionState(inspectReturnAction, null);
  const [accepted, setAccepted] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const payload = useMemo(
    () =>
      JSON.stringify({
        returnId,
        lines: lines.map((line) => ({
          returnItemId: line.id,
          acceptedQty: Number(accepted[line.id] ?? 0),
          rejectedQty: line.quantity - Number(accepted[line.id] ?? 0),
          note: notes[line.id] || null,
        })),
      }),
    [accepted, lines, notes, returnId],
  );

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="payload" value={payload} />

      <div className="space-y-2">
        {lines.map((line) => {
          const acceptedQty = Number(accepted[line.id] ?? 0);
          const rejectedQty = line.quantity - acceptedQty;
          return (
            <div key={line.id} className="rounded-lg border border-slate-200 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="text-xs font-medium text-slate-800">
                  {line.productName}
                  {line.attributesText ? ` · ${line.attributesText}` : ""}
                </p>
                <p className="font-mono text-[11px] text-slate-500">{line.sku}</p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">Returned quantity: {line.quantity}</p>

              {line.alreadyInspected ? (
                <p className="mt-1 text-[11px] text-emerald-700">Already inspected — locked.</p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label>
                    <span className="field-label">Accepted (sellable)</span>
                    <input
                      type="number"
                      min={0}
                      max={line.quantity}
                      value={accepted[line.id] ?? ""}
                      onChange={(event) => setAccepted((current) => ({ ...current, [line.id]: event.target.value }))}
                      className="input input-sm"
                      placeholder="0"
                    />
                  </label>
                  <div>
                    <span className="field-label">Rejected / damaged</span>
                    <p className="flex h-8 items-center rounded-lg border border-slate-200 bg-slate-50 px-2 text-sm tabular-nums text-slate-700">
                      {Number.isFinite(rejectedQty) ? Math.max(0, rejectedQty) : line.quantity}
                    </p>
                  </div>
                  <label className="col-span-2">
                    <span className="field-label">Inspection note</span>
                    <input
                      value={notes[line.id] ?? ""}
                      onChange={(event) => setNotes((current) => ({ ...current, [line.id]: event.target.value }))}
                      className="input input-sm"
                      placeholder="Scuff on heel, missing box…"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <FormFeedback state={state} />
        <button
          type="submit"
          disabled={pending || lines.every((line) => line.alreadyInspected)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Save inspection
        </button>
      </div>
    </form>
  );
}
