/**
 * Client-safe money helpers. Integer paisa arithmetic only — this module must
 * never import Prisma or server code, and it never does float money maths.
 */

export function parseAmountToPaisa(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/,/g, "");
  if (text === "") return null;
  if (!/^-?\d*(\.\d{0,2})?$/.test(text)) return null;
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const [whole = "0", fraction = ""] = unsigned.split(".");
  const paisa = Number.parseInt(whole || "0", 10) * 100 + Number.parseInt((fraction + "00").slice(0, 2), 10);
  if (!Number.isFinite(paisa)) return null;
  return negative ? -paisa : paisa;
}

export function formatPaisa(paisa: number, decimals = 2): string {
  const rounded = Math.round(paisa);
  const negative = rounded < 0;
  const absolute = Math.abs(rounded);
  const whole = Math.floor(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = decimals === 0 ? grouped : `${grouped}.${fraction}`;
  return negative ? `-${body}` : body;
}

/** Display-only formatting of an amount coming from the database as a string. */
export function formatAmount(value: string | number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || value === "") return "0.00";
  const paisa = parseAmountToPaisa(value);
  if (paisa === null) return String(value);
  if (decimals === 2) return formatPaisa(paisa, 2);
  const whole = Math.round(paisa / 100);
  return formatPaisa(whole * 100, 0);
}

export function lineTotalPaisa(quantity: number, unitPricePaisa: number, discountPaisa: number): number {
  return quantity * unitPricePaisa - discountPaisa;
}

export function formatQuantity(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString("en-US");
}
