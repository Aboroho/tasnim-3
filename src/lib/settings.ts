export const SETTING_KEYS = {
  defaultOrderStatus: "orders.default_status",
  lowStockThreshold: "inventory.low_stock_threshold",
  trackingSyncIntervalMinutes: "courier.tracking_sync_interval_minutes",
  trackingSyncBatchSize: "courier.tracking_sync_batch_size",
  businessName: "business.name",
} as const;

export const SETTING_DEFAULTS: Record<string, string> = {
  [SETTING_KEYS.defaultOrderStatus]: "PENDING",
  [SETTING_KEYS.lowStockThreshold]: "5",
  [SETTING_KEYS.trackingSyncIntervalMinutes]: "30",
  [SETTING_KEYS.trackingSyncBatchSize]: "25",
  [SETTING_KEYS.businessName]: "Tasnim",
};
