import { z } from "zod";

export const orderLineSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.coerce.number().int().min(1).max(999),
  unitPrice: z.union([z.string(), z.number()]).transform((value) => String(value)),
  lineDiscount: z.union([z.string(), z.number()]).optional().transform((value) => (value === undefined ? "0" : String(value))),
});

export const createOrderSchema = z.object({
  customerId: z.string().optional().nullable(),
  customerName: z.string().trim().min(2, "Customer name is required.").max(120),
  customerPhone: z.string().trim().min(6, "Phone number is required.").max(20),
  customerAltPhone: z.string().trim().max(20).optional().nullable(),
  deliveryAddress: z.string().trim().min(5, "Delivery address is required.").max(500),
  deliveryArea: z.string().trim().max(120).optional().nullable(),
  deliveryCity: z.string().trim().max(120).optional().nullable(),
  channelId: z.string().min(1, "Select a sales channel."),
  placedAt: z.string().optional().nullable(),
  items: z.array(orderLineSchema).min(1, "Add at least one product."),
  orderDiscount: z.union([z.string(), z.number()]).optional(),
  shippingCharge: z.union([z.string(), z.number()]).optional(),
  packagingCharge: z.union([z.string(), z.number()]).optional(),
  codAmount: z.union([z.string(), z.number()]).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["PENDING", "CONFIRMED"]).optional(),
});

export type CreateOrderFormValues = z.infer<typeof createOrderSchema>;

export const deliveryOutcomeSchema = z.object({
  orderId: z.string().min(1),
  note: z.string().trim().max(500).optional().nullable(),
  lines: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        delivered: z.coerce.number().int().min(0),
        returned: z.coerce.number().int().min(0),
        returnInProgress: z.coerce.number().int().min(0),
      }),
    )
    .min(1),
});

export const bulkOrderLineSchema = z.object({
  customerName: z.string().trim().min(2),
  customerPhone: z.string().trim().min(6),
  deliveryAddress: z.string().trim().min(5),
  channelId: z.string().min(1),
  sku: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1),
  unitPrice: z.union([z.string(), z.number()]).optional(),
  codAmount: z.union([z.string(), z.number()]).optional(),
  notes: z.string().optional().nullable(),
});
