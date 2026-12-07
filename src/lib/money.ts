import { Prisma } from "@/generated/prisma/client";

/**
 * All monetary and costing arithmetic goes through Prisma.Decimal.
 * JavaScript number arithmetic is never used for money.
 */
export type Money = Prisma.Decimal;
export type MoneyInput =
  | string
  | number
  | Prisma.Decimal
  | { toString(): string }
  | null
  | undefined;

export const ZERO = new Prisma.Decimal(0);
export const HUNDRED = new Prisma.Decimal(100);

type DecimalConstructor = new (value?: string | number | Prisma.Decimal) => Prisma.Decimal;
const DecimalCtor = Prisma.Decimal as unknown as DecimalConstructor;

export function D(value: MoneyInput): Prisma.Decimal {
  if (value === null || value === undefined || value === "") return new DecimalCtor(0);
  if (value instanceof Prisma.Decimal) return new DecimalCtor(value);
  if (typeof value === "object" && "toString" in value) return new DecimalCtor(String(value));
  return new DecimalCtor(value);
}

/** Parse a user-entered amount; returns null when the text is not a valid amount. */
export function parseMoney(value: unknown): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().replace(/,/g, "");
  if (raw === "") return null;
  try {
    const dec = new DecimalCtor(raw);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

export function add(...values: MoneyInput[]): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((acc, v) => acc.plus(D(v)), ZERO);
}

export function sub(a: MoneyInput, b: MoneyInput): Prisma.Decimal {
  return D(a).minus(D(b));
}

export function mul(a: MoneyInput, b: MoneyInput): Prisma.Decimal {
  return D(a).times(D(b));
}

export function money(value: MoneyInput): Prisma.Decimal {
  return D(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function cost(value: MoneyInput): Prisma.Decimal {
  return D(value).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export function sum(values: MoneyInput[]): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((acc, v) => acc.plus(D(v)), ZERO);
}

export function isNegative(value: MoneyInput): boolean {
  return D(value).isNegative() && !D(value).isZero();
}

export function isZero(value: MoneyInput): boolean {
  return D(value).isZero();
}

export function toNumber(value: MoneyInput): number {
  return D(value).toNumber();
}

/** Format for display: "1,234.50" (no currency symbol — BDT is implied app-wide). */
export function formatMoney(value: MoneyInput, decimals = 2): string {
  const dec = D(value).toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
  const negative = dec.isNegative();
  const fixed = dec.abs().toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = fraction ? `${grouped}.${fraction}` : grouped;
  return negative ? `-${body}` : body;
}

export function formatQty(value: number | null | undefined): string {
  if (value === null || value === undefined) return "0";
  return value.toLocaleString("en-US");
}

/**
 * Split `total` into parts proportional to `weights`, using integer paisa so the
 * parts always add up to exactly `total` (largest remainder method).
 */
export function allocateProportionally(total: MoneyInput, weights: MoneyInput[]): Prisma.Decimal[] {
  const totalPaisa = D(total).times(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  if (weights.length === 0) return [];
  const weightValues = weights.map((w) => D(w));
  const weightSum = weightValues.reduce<Prisma.Decimal>((acc, w) => acc.plus(w), ZERO);

  if (weightSum.isZero() || weightSum.isNegative()) {
    // Even split when there is nothing to weight by.
    return allocateEqually(total, weights.length);
  }

  const rawShares = weightValues.map((w) => totalPaisa.times(w).dividedBy(weightSum));
  const floors = rawShares.map((share) => share.toDecimalPlaces(0, Prisma.Decimal.ROUND_FLOOR));
  const flooredSum = floors.reduce<Prisma.Decimal>((acc, f) => acc.plus(f), ZERO);
  let remainder = totalPaisa.minus(flooredSum).toNumber();

  const order = rawShares
    .map((share, index) => ({ index, fraction: share.minus(floors[index]!) }))
    .sort((a, b) => b.fraction.comparedTo(a.fraction) || a.index - b.index);

  const result = [...floors];
  let cursor = 0;
  while (remainder > 0 && order.length > 0) {
    const slot = order[cursor % order.length]!;
    result[slot.index] = result[slot.index]!.plus(1);
    remainder -= 1;
    cursor += 1;
  }

  return result.map((paisa) => paisa.dividedBy(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP));
}

export function allocateEqually(total: MoneyInput, parts: number): Prisma.Decimal[] {
  if (parts <= 0) return [];
  return allocateProportionally(total, Array.from({ length: parts }, () => new Prisma.Decimal(1)));
}

/** Weighted average cost after receiving `incomingQty` at `incomingUnitCost`. */
export function weightedAverageCost(params: {
  currentQty: number;
  currentAvgCost: MoneyInput;
  incomingQty: number;
  incomingUnitCost: MoneyInput;
}): Prisma.Decimal {
  const { currentQty, currentAvgCost } = params;
  const incomingQty = Math.max(0, Math.trunc(params.incomingQty));
  const incomingCost = D(params.incomingUnitCost);

  if (incomingQty <= 0) return cost(currentAvgCost);
  const baseQty = Math.max(0, Math.trunc(currentQty));
  if (baseQty <= 0) return cost(incomingCost);

  const existingValue = D(currentAvgCost).times(baseQty);
  const incomingValue = incomingCost.times(incomingQty);
  const totalQty = baseQty + incomingQty;
  return cost(existingValue.plus(incomingValue).dividedBy(totalQty));
}
