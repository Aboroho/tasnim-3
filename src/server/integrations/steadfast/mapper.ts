import type {
  NormalizedSettlementLine,
  SteadfastPayment,
  SteadfastPaymentResponse,
} from "@/server/integrations/steadfast/types";
import { D, money } from "@/lib/money";

function pick(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function toAmount(value: unknown): string {
  const parsed = D(typeof value === "string" || typeof value === "number" ? value : 0);
  return money(parsed).toFixed(2);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * The payout payload nests the settled parcels in a list whose exact key has
 * changed between API revisions. We look in the documented places, keep the raw
 * line for audit, and never invent values: unknown fields are left at zero but
 * are always visible in the stored snapshot.
 */
export function extractSettlementLines(response: SteadfastPaymentResponse | null): NormalizedSettlementLine[] {
  if (!response) return [];
  const payment = asRecord(response.payment) ?? asRecord(response);
  if (!payment) return [];

  const candidateKeys = ["consignments", "consignment", "data", "items", "bills", "details", "records"];
  let rawLines: unknown[] = [];
  for (const key of candidateKeys) {
    const candidate = payment[key] ?? (response as Record<string, unknown>)[key];
    if (Array.isArray(candidate)) {
      rawLines = candidate;
      break;
    }
    const nested = asRecord(candidate);
    if (nested) {
      for (const nestedKey of candidateKeys) {
        const list = nested[nestedKey];
        if (Array.isArray(list)) {
          rawLines = list;
          break;
        }
      }
      if (rawLines.length > 0) break;
    }
  }

  return rawLines
    .map((raw) => asRecord(raw))
    .filter((raw): raw is Record<string, unknown> => raw !== null)
    .map((raw) => {
      const invoice = pick(raw, ["invoice", "invoice_id", "merchant_invoice", "order_invoice"]);
      if (typeof invoice !== "string" || invoice.trim() === "") return null;

      const collected = pick(raw, ["cod_amount", "collected_amount", "amount", "collected", "cash_collected"]);
      const courierCharge = pick(raw, ["delivery_charge", "delivery_fee", "courier_charge", "charge", "shipping_charge"]);
      const returnCharge = pick(raw, ["return_charge", "return_fee", "return_delivery_charge"]);
      const otherDeduction = pick(raw, ["other_deduction", "adjustment", "deduction", "other_charge"]);
      const netPayable = pick(raw, ["net_payable", "net_amount", "payable_amount", "payout", "total"]);

      const consignment = pick(raw, ["consignment_id", "cid"]);
      const tracking = pick(raw, ["tracking_code", "tracking_id", "tracking"]);

      const collectedAmount = toAmount(collected);
      const courierChargeAmount = toAmount(courierCharge);
      const returnChargeAmount = toAmount(returnCharge);
      const otherDeductionAmount = toAmount(otherDeduction);
      const netPayableAmount =
        netPayable !== undefined
          ? toAmount(netPayable)
          : D(collectedAmount)
              .minus(D(courierChargeAmount))
              .minus(D(returnChargeAmount))
              .minus(D(otherDeductionAmount))
              .toFixed(2);

      return {
        invoice: invoice.trim(),
        consignmentId: consignment !== undefined ? String(consignment) : null,
        trackingCode: tracking !== undefined ? String(tracking) : null,
        collectedAmount,
        courierCharge: courierChargeAmount,
        returnCharge: returnChargeAmount,
        otherDeduction: otherDeductionAmount,
        netPayable: netPayableAmount,
        raw,
      } satisfies NormalizedSettlementLine;
    })
    .filter((line): line is NormalizedSettlementLine => line !== null);
}

export function paymentSummary(payment: SteadfastPayment | undefined) {
  return {
    paymentId: payment?.payment_id,
    method: payment?.method ?? null,
    amount: toAmount(payment?.amount),
    courierCharges: toAmount(payment?.charges),
    total: toAmount(payment?.total ?? payment?.amount),
    statusLabel: payment?.status_label ?? null,
    createdAt: parseDate(payment?.created_at),
    readyAt: parseDate(payment?.ready_at),
    paidAt: parseDate(payment?.paid_at),
  };
}

export function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const COURIER_FINAL_STATUSES = new Set(["delivered", "partial_delivered", "cancelled"]);
