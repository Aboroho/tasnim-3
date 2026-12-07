import { describe, expect, it } from "vitest";
import {
  add,
  allocateEqually,
  allocateProportionally,
  D,
  formatMoney,
  money,
  mul,
  parseMoney,
  sub,
  sum,
} from "@/lib/money";

describe("Decimal money helpers", () => {
  it("rounds half up to two decimal places", () => {
    expect(money("10.005").toFixed(2)).toBe("10.01");
    expect(money("10.004").toFixed(2)).toBe("10.00");
    expect(money(0.1 + 0.2).toFixed(2)).toBe("0.30");
  });

  it("never leaks floating point artefacts through arithmetic", () => {
    const total = add("0.1", "0.2", "0.3");
    expect(total.toString()).toBe("0.6");
    expect(mul("19.99", 3).toString()).toBe("59.97");
    expect(sub("100", "33.33").toString()).toBe("66.67");
    expect(sum(["1.15", "2.15", "3.15"]).toString()).toBe("6.45");
  });

  it("parses user entered amounts and rejects junk", () => {
    expect(parseMoney("1,234.50")?.toString()).toBe("1234.5");
    expect(parseMoney(" 12 ")).not.toBeNull();
    expect(parseMoney("twelve")).toBeNull();
    expect(parseMoney("")).toBeNull();
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney(Infinity)).toBeNull();
  });

  it("formats with thousands separators and negatives", () => {
    expect(formatMoney("1234567.5")).toBe("1,234,567.50");
    expect(formatMoney(-42)).toBe("-42.00");
    expect(formatMoney("0")).toBe("0.00");
    expect(formatMoney("10.5", 0)).toBe("11");
  });

  it("allocates proportionally with exact paisa totals (largest remainder)", () => {
    const shares = allocateProportionally("100", [1, 1, 1]);
    const totalPaisa = shares.reduce((acc, share) => acc.plus(share.times(100)), D(0));
    expect(totalPaisa.toString()).toBe("10000");
    expect(shares.map((share) => share.toFixed(2))).toEqual(["33.34", "33.33", "33.33"]);
  });

  it("allocates by weight and falls back to equal splits", () => {
    const weighted = allocateProportionally("900", ["100", "200"]);
    expect(weighted.map((share) => share.toFixed(2))).toEqual(["300.00", "600.00"]);

    const equal = allocateEqually("10", 4);
    expect(equal.reduce((acc, share) => acc.plus(share), D(0)).toFixed(2)).toBe("10.00");
    const flat = allocateProportionally("50", ["0", "0"]);
    expect(flat.map((share) => share.toFixed(2))).toEqual(["25.00", "25.00"]);
  });
});
