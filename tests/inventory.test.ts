import { describe, expect, it } from "vitest";
import { availableStock } from "@/lib/inventory";

describe("available stock", () => {
  it("does not subtract stock in separate buckets a second time", () => {
    const balance = { onHand: 7, reserved: 2, courierCustody: 3, transferInTransit: 1, returnInProgress: 1, damaged: 1 };
    expect(availableStock(balance)).toBe(5);
  });

  it("accounts for reservations", () => {
    expect(availableStock({ onHand: 5, reserved: 5 })).toBe(0);
  });
});
