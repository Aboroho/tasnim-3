/** Shapes of the Steadfast Merchant API v1 (portal.packzy.com/api/v1). */
export type SteadfastCreateOrderRequest = {
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
  item_description?: string;
  total_lot?: number;
};

export type SteadfastConsignment = {
  consignment_id: number | string;
  invoice: string;
  tracking_code: string;
  recipient_name?: string;
  recipient_phone?: string;
  recipient_address?: string;
  cod_amount?: number;
  status?: string;
  note?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
};

export type SteadfastCreateOrderResponse = {
  status?: number | string;
  message?: string;
  consignment?: SteadfastConsignment;
  errors?: Record<string, string[]>;
};

export type SteadfastStatusResponse = {
  status?: number | string;
  delivery_status?: string;
  return_status?: string | null;
  message?: string;
  [key: string]: unknown;
};

export type SteadfastPayment = {
  payment_id: string;
  amount?: number | string;
  method?: string;
  due_bills?: number | string;
  paid_bills?: number | string;
  charges?: number | string;
  total?: number | string;
  status_label?: string;
  created_at?: string;
  ready_at?: string;
  paid_at?: string | null;
  [key: string]: unknown;
};

export type SteadfastPaymentResponse = {
  status?: number | string;
  message?: string;
  payment?: SteadfastPayment;
  [key: string]: unknown;
};

export type NormalizedSettlementLine = {
  invoice: string;
  consignmentId: string | null;
  trackingCode: string | null;
  collectedAmount: string;
  courierCharge: string;
  returnCharge: string;
  otherDeduction: string;
  netPayable: string;
  raw: Record<string, unknown>;
};
