"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { recordDeliveryAction } from "@/server/actions/orders";
import { FormFeedback } from "@/components/forms/action-form";

export type DeliveryLine = {
  orderItemId: string;
  sku: string;
  productName: string;
  variantName: string;
  dispatchedQty: number;
  deliveredQty: number;
  returnedQty: number;
  returnInProgressQty: number;
};

export function DeliveryForm({ orderId, lines }: { orderId: string; lines: DeliveryLine[] }) {
  const [state, formAction, pending] = useActionState(recordDeliveryAction, null);
  const [values, setValues] = useState<Record<string, { delivered: string; returned: string; returnInProgress: string }>>(
    () =>
      Object.fromEntries(
        lines.map((line) => [line.orderItemId, { delivered: "", returned: "", returnInProgress: "" }]),
      ),
  );
  const [note, setNote] = useState("");

  const payload = useMemo(
    () =>
      JSON.stringify({
        orderId,
        note: note || null,
        lines: lines.map((line) => {
          const entry = values[line.orderItemId];
          return {
            orderItemId: line.orderItemId,
            delivered: Number(entry?.delivered || 0),
            returned: Number(entry?.returned || 0),
            returnInProgress: Number(entry?.returnInProgress || 0),
          };
        }),
      }),
    [lines, note, orderId, values],
  );

  const update = (orderItemId: string, field: "delivered" | "returned" | "returnInProgress", value: string) =>
    setValues((current) => ({
      ...current,
      [orderItemId]: { ...(current[orderItemId] ?? { delivered: "", returned: "", returnInProgress: "" }), [field]: value },
    }));

  const hasInput = Object.values(values).some(
    (entry) => Number(entry.delivered || 0) + Number(entry.returned || 0) + Number(entry.returnInProgress || 0) > 0,
  );

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="payload" value={payload} />

      <div className="space-y-2">
        {lines.map((line) => {
          const remaining = Math.max(
            0,
            line.dispatchedQty - line.deliveredQty - line.returnedQty - line.returnInProgressQty,
          );
          const entry = values[line.orderItemId]!;
          return (
            <div key={line.orderItemId} className="rounded-lg border border-slate-200 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="text-xs font-medium text-slate-800">
                  {line.productName}
                  {line.variantName ? ` · ${line.variantName}` : ""}
                </p>
                <p className="font-mono text-[11px] text-slate-500">{line.sku}</p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Dispatched {line.dispatchedQty} · delivered {line.deliveredQty} · returned {line.returnedQty} · returning{" "}
                {line.returnInProgressQty} · <strong className="text-slate-700">{remaining} pending</strong>
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="field-label">Delivered</span>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    value={entry.delivered}
                    onChange={(event) => update(line.orderItemId, "delivered", event.target.value)}
                    className="input input-sm"
                    placeholder="0"
                  />
                </label>
                <label className="block">
                  <span className="field-label">Returned</span>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    value={entry.returned}
                    onChange={(event) => update(line.orderItemId, "returned", event.target.value)}
                    className="input input-sm"
                    placeholder="0"
                  />
                </label>
                <label className="block">
                  <span className="field-label">Returning</span>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    value={entry.returnInProgress}
                    onChange={(event) => update(line.orderItemId, "returnInProgress", event.target.value)}
                    className="input input-sm"
                    placeholder="0"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <label className="field-label" htmlFor="delivery-note">
          Note
        </label>
        <input
          id="delivery-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="input input-sm"
          placeholder="Rider note, partial delivery reason…"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <FormFeedback state={state} />
        <button
          type="submit"
          disabled={pending || !hasInput}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Record outcome
        </button>
      </div>
    </form>
  );
}
