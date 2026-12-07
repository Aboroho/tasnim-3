"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ValidationError } from "@/server/errors";
import {
  createExchange,
  createReturn,
  inspectReturn,
  markExchangeFulfilled,
  markReturnPhysicallyReceived,
} from "@/server/services/returns";

export async function createReturnAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState<{ id: string; returnNumber: string } | undefined>> {
  try {
    const { userId } = await requireActionActor("returns.create", { storeScoped: true });
    const raw = String(formData.get("payload") ?? "null");
    const payload: unknown =
      raw && raw !== "null"
        ? JSON.parse(raw)
        : {
            ...Object.fromEntries(formData.entries()),
            items: Array.from(formData.entries())
              .filter(([key]) => key.startsWith("qty_"))
              .map(([key, value]) => ({
                orderItemId: key.slice(4),
                quantity: Number(value),
                reason: String(formData.get(`reason_${key.slice(4)}`) ?? "") || null,
              })),
          };
    const parsed = z
      .object({
        orderId: z.string().min(1),
        source: z.enum(["COURIER", "CUSTOMER"]),
        reason: z.string().trim().max(500).optional().nullable(),
        items: z
          .array(z.object({ orderItemId: z.string().min(1), quantity: z.coerce.number().int().min(0), reason: z.string().trim().max(200).optional().nullable() }))
          .min(1),
      })
      .safeParse(payload);
    if (!parsed.success) throw new ValidationError("Check the return details.");

    const record = await createReturn({
      orderId: parsed.data.orderId,
      actorId: userId,
      source: parsed.data.source,
      reason: parsed.data.reason ?? null,
      items: parsed.data.items.filter((item) => item.quantity > 0),
    });
    revalidatePath("/orders/returns");
    revalidatePath(`/orders/${parsed.data.orderId}`);
    return { ok: true, data: { id: record.id, returnNumber: record.returnNumber }, message: `Return ${record.returnNumber} created.` };
  } catch (error) {
    return toActionError(error);
  }
}

export async function receiveReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("returns.receive", { storeScoped: true });
    const returnId = String(formData.get("returnId") ?? "");
    const courierReturnStatus = String(formData.get("courierReturnStatus") ?? "").trim() || null;
    await markReturnPhysicallyReceived({ returnId, actorId: userId, courierReturnStatus });
    revalidatePath(`/orders/returns/${returnId}`);
    revalidatePath("/orders/returns");
    return { ok: true, data: undefined, message: "Physical receipt recorded. Inspect the goods next." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function inspectReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("returns.inspect", { storeScoped: true });
    const returnId = String(formData.get("returnId") ?? "");
    const parsed = z
      .array(
        z.object({
          returnItemId: z.string().min(1),
          acceptedQty: z.coerce.number().int().min(0),
          rejectedQty: z.coerce.number().int().min(0),
          note: z.string().trim().max(200).optional().nullable(),
        }),
      )
      .safeParse(JSON.parse(String(formData.get("payload") ?? "null")));
    if (!parsed.success) throw new ValidationError("Check the inspection quantities.");

    await inspectReturn({ returnId, actorId: userId, lines: parsed.data });
    revalidatePath(`/orders/returns/${returnId}`);
    revalidatePath("/orders/returns");
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Inspection saved. Accepted goods are back in stock." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createExchangeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState<{ id: string } | undefined>> {
  try {
    const { userId } = await requireActionActor("exchanges.create", { storeScoped: true });
    const raw = String(formData.get("payload") ?? "null");
    const payload: unknown =
      raw && raw !== "null"
        ? JSON.parse(raw)
        : {
            ...Object.fromEntries(formData.entries()),
            items: Array.from(formData.entries())
              .filter(([key]) => key.startsWith("qty_"))
              .map(([key, value]) => ({
                originalOrderItemId: key.slice(4),
                quantity: Number(value),
                replacementVariantId: String(formData.get(`variant_${key.slice(4)}`) ?? ""),
              })),
          };
    const parsed = z
      .object({
        originalOrderId: z.string().min(1),
        note: z.string().trim().max(500).optional().nullable(),
        items: z
          .array(
            z.object({
              originalOrderItemId: z.string().min(1),
              replacementVariantId: z.string().min(1),
              quantity: z.coerce.number().int().min(0),
            }),
          )
          .min(1),
      })
      .safeParse(payload);
    if (!parsed.success) throw new ValidationError("Check the exchange details.");

    const exchange = await createExchange({
      originalOrderId: parsed.data.originalOrderId,
      actorId: userId,
      note: parsed.data.note ?? null,
      items: parsed.data.items.filter((item) => item.quantity > 0),
    });
    revalidatePath("/orders/exchanges");
    revalidatePath(`/orders/${parsed.data.originalOrderId}`);
    return { ok: true, data: { id: exchange.id }, message: `Exchange ${exchange.exchangeNumber} created with a linked replacement order.` };
  } catch (error) {
    return toActionError(error);
  }
}

export async function fulfilExchangeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("exchanges.create");
    const exchangeId = String(formData.get("exchangeId") ?? "");
    await markExchangeFulfilled(exchangeId, userId);
    revalidatePath("/orders/exchanges");
    return { ok: true, data: undefined, message: "Exchange marked fulfilled." };
  } catch (error) {
    return toActionError(error);
  }
}
