import { describe, expect, it } from "vitest";
import { buildQuery, firstParam, pageRange, paginate, readPage, readPageSize } from "@/lib/pagination";
import { normalizeBdPhone, isValidBdPhone } from "@/lib/phone";

describe("pagination helpers", () => {
  it("clamps page inputs to safe defaults", () => {
    expect(readPage({})).toBe(1);
    expect(readPage({ page: "3" })).toBe(3);
    expect(readPage({ page: "-4" })).toBe(1);
    expect(readPage({ page: "abc" })).toBe(1);
    expect(readPageSize({ size: "50" })).toBe(50);
    expect(readPageSize({ size: "7" })).toBe(20);
    expect(firstParam(["a", "b"])).toBe("a");
  });

  it("builds query strings while preserving filters", () => {
    expect(buildQuery({ q: "shoe", page: "2" }, { page: 3 })).toBe("?q=shoe&page=3");
    expect(buildQuery({ q: "shoe", status: "DELIVERED" }, { status: null })).toBe("?q=shoe");
    expect(buildQuery({}, {})).toBe("");
  });

  it("computes skip/take and totals", () => {
    expect(pageRange(3, 20)).toEqual({ skip: 40, take: 20 });
    const result = paginate([1, 2], 42, 2, 20);
    expect(result.pageCount).toBe(3);
    expect(paginate([], 0, 1, 20).pageCount).toBe(1);
  });
});

describe("Bangladeshi phone normalization", () => {
  it("normalizes local, international and dashes formats", () => {
    expect(normalizeBdPhone("01711-000000")).toBe("01711000000");
    expect(normalizeBdPhone("+8801711000000")).toBe("01711000000");
    expect(normalizeBdPhone("8801711000000")).toBe("01711000000");
    expect(normalizeBdPhone("0171100000")).toBeNull();
    expect(normalizeBdPhone("0212345678")).toBeNull();
  });

  it("validates normalized numbers", () => {
    expect(isValidBdPhone("01711000000")).toBe(true);
    expect(isValidBdPhone("0171100000")).toBe(false);
  });
});
