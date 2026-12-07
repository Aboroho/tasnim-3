export const INTERNAL_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  READY_TO_DISPATCH: "Ready to dispatch",
  DISPATCHED: "Dispatched",
  PARTIALLY_DELIVERED: "Partially delivered",
  DELIVERED: "Delivered",
  RETURN_IN_PROGRESS: "Return in progress",
  PARTIALLY_RETURNED: "Partially returned",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};

/** Statuses that keep an order's stock reservation alive. */
export const RESERVING_STATUSES = ["PENDING", "CONFIRMED"] as const;

/** Statuses where dispatch / delivery actions are allowed. */
export const DISPATCHABLE_STATUSES = ["READY_TO_DISPATCH"] as const;

export const PRODUCT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  ARCHIVED: "Archived",
};

export const PURCHASE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  CONFIRMED: "Confirmed",
  PARTIALLY_RECEIVED: "Partially received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

export const TRANSFER_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  IN_TRANSIT: "In transit",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

export const RETURN_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  AWAITING_PHYSICAL_RECEIPT: "Awaiting physical receipt",
  RECEIVED: "Received",
  INSPECTED: "Inspected",
  CANCELLED: "Cancelled",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  REVIEWED: "Reviewed",
  CONFIRMED: "Confirmed",
  VOID: "Void",
};

export const SETTLEMENT_MATCH_LABELS: Record<string, string> = {
  MATCHED: "Matched",
  UNMATCHED: "Unmatched",
  DUPLICATE: "Duplicate",
  CONFLICT: "Conflict",
  EXCLUDED: "Excluded",
};

export const COURIER_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  in_review: "In review",
  hold: "On hold",
  delivered_approval_pending: "Delivered (approval pending)",
  partial_delivered_approval_pending: "Partially delivered (approval pending)",
  cancelled_approval_pending: "Cancelled (approval pending)",
  unknown_approval_pending: "Unknown (approval pending)",
  delivered: "Delivered",
  partial_delivered: "Partially delivered",
  cancelled: "Cancelled",
};

export const FINAL_COURIER_STATUSES = ["delivered", "partial_delivered", "cancelled"];
export const RETURNED_TO_MERCHANT_STATUSES = [
  "cancelled_return_received",
  "partial_delivered_return_received",
];
