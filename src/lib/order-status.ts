export type BulkOrderTarget = "CONFIRMED" | "CANCELLED";

/** Bulk transitions intentionally exclude dispatch, courier and delivery states. */
export function bulkOrderTransitionError(input: {
  currentStatus: string;
  targetStatus: BulkOrderTarget;
  bookingStatus?: string | null;
}): string | null {
  if (input.targetStatus === "CONFIRMED") {
    return input.currentStatus === "PENDING" ? null : "Only pending orders can be confirmed.";
  }

  if (input.currentStatus === "CANCELLED") return "This order is already cancelled.";
  if (
    [
      "DISPATCHED",
      "PARTIALLY_DELIVERED",
      "DELIVERED",
      "RETURN_IN_PROGRESS",
      "PARTIALLY_RETURNED",
      "RETURNED",
    ].includes(input.currentStatus)
  ) {
    return "A dispatched or delivered order cannot be cancelled. Use the returns workflow instead.";
  }
  if (input.bookingStatus === "BOOKED" && input.currentStatus === "READY_TO_DISPATCH") {
    return "This parcel is already booked with the courier. Cancel the booking with the provider first.";
  }
  return null;
}
