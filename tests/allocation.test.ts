import { describe, expect, it } from "vitest";
import { computeCostAllocations } from "@/lib/allocation";
import { sum } from "@/lib/money";

const items = [
  { id: "item-a", orderedQty: 10, unitCost: "100" },
  { id: "item-b", orderedQty: 10, unitCost: "300" },
];

function allocatedTotal(result: ReturnType<typeof computeCostAllocations>) {
  return sum(Array.from(result.perItem.values())).toFixed(2);
}

describe("landed cost allocation", () => {
  it("allocates shared cost by line value", () => {
    const result = computeCostAllocations({
      items,
      costs: [{ amount: "400", type: "SHARED", allocationMethod: "BY_VALUE" }],
    });
    expect(result.perItem.get("item-a")!.toFixed(2)).toBe("100.00");
    expect(result.perItem.get("item-b")!.toFixed(2)).toBe("300.00");
    expect(allocatedTotal(result)).toBe("400.00");
  });

  it("allocates by quantity and equally", () => {
    const byQty = computeCostAllocations({
      items,
      costs: [{ amount: "100", type: "SHARED", allocationMethod: "BY_QUANTITY" }],
    });
    expect(byQty.perItem.get("item-a")!.toFixed(2)).toBe("50.00");
    expect(byQty.perItem.get("item-b")!.toFixed(2)).toBe("50.00");

    const equal = computeCostAllocations({
      items,
      costs: [{ amount: "10.01", type: "SHARED", allocationMethod: "EQUAL" }],
    });
    expect(allocatedTotal(equal)).toBe("10.01");
  });

  it("splits a direct cost across the lines it names", () => {
    const result = computeCostAllocations({
      items,
      costs: [
        {
          amount: "50",
          type: "DIRECT",
          allocationMethod: "BY_VALUE",
          manualAllocations: { "item-a": "1", "item-b": "1" },
        },
      ],
    });
    expect(result.perItem.get("item-a")!.toFixed(2)).toBe("25.00");
    expect(result.perItem.get("item-b")!.toFixed(2)).toBe("25.00");
  });

  it("adds multiple costs without losing paisa", () => {
    const result = computeCostAllocations({
      items,
      costs: [
        { amount: "333.33", type: "SHARED", allocationMethod: "BY_VALUE" },
        { amount: "66.67", type: "SHARED", allocationMethod: "BY_VALUE" },
      ],
    });
    expect(allocatedTotal(result)).toBe("400.00");
    expect(result.perCost).toHaveLength(2);
  });

  it("uses manual allocations proportionally when supplied", () => {
    const result = computeCostAllocations({
      items,
      costs: [
        {
          amount: "90",
          type: "SHARED",
          allocationMethod: "MANUAL",
          manualAllocations: { "item-a": "1", "item-b": "2" },
        },
      ],
    });
    expect(result.perItem.get("item-a")!.toFixed(2)).toBe("30.00");
    expect(result.perItem.get("item-b")!.toFixed(2)).toBe("60.00");
  });
});
