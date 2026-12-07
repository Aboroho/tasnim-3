import { describe, expect, it } from "vitest";
import { bulkOrderTransitionError } from "@/lib/order-status";

describe("bulk internal order status transition policy", () => {
  it("confirms only pending orders, including independently mixed selections", () => {
    expect(
      bulkOrderTransitionError({ currentStatus: "PENDING", targetStatus: "CONFIRMED" }),
    ).toBeNull();
    expect(
      bulkOrderTransitionError({ currentStatus: "CONFIRMED", targetStatus: "CONFIRMED" }),
    ).toContain("Only pending");
    expect(
      bulkOrderTransitionError({ currentStatus: "DISPATCHED", targetStatus: "CONFIRMED" }),
    ).toContain("Only pending");
  });

  it("allows safe pending and confirmed cancellations, but preserves dispatch and delivery workflows", () => {
    expect(
      bulkOrderTransitionError({ currentStatus: "PENDING", targetStatus: "CANCELLED" }),
    ).toBeNull();
    expect(
      bulkOrderTransitionError({ currentStatus: "CONFIRMED", targetStatus: "CANCELLED" }),
    ).toBeNull();
    expect(
      bulkOrderTransitionError({ currentStatus: "DELIVERED", targetStatus: "CANCELLED" }),
    ).toContain("returns workflow");
    expect(
      bulkOrderTransitionError({ currentStatus: "DISPATCHED", targetStatus: "CANCELLED" }),
    ).toContain("returns workflow");
    expect(
      bulkOrderTransitionError({ currentStatus: "CANCELLED", targetStatus: "CANCELLED" }),
    ).toContain("already cancelled");
  });

  it("never cancels a booked ready-to-dispatch parcel or exposes dispatch as a bulk target", () => {
    expect(
      bulkOrderTransitionError({
        currentStatus: "READY_TO_DISPATCH",
        targetStatus: "CANCELLED",
        bookingStatus: "BOOKED",
      }),
    ).toContain("provider");
    expect(
      bulkOrderTransitionError({
        currentStatus: "READY_TO_DISPATCH",
        targetStatus: "CANCELLED",
        bookingStatus: null,
      }),
    ).toBeNull();
  });
});
