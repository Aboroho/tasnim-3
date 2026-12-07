"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState } from "@/server/errors";
import { createOrderSchema, deliveryOutcomeSchema } from "@/schemas/order";
import {
  cancelOrder,
  confirmDispatch,
  confirmOrder,
  createOrder,
  recordDeliveryOutcomes,
  type OrderLineInput,
} from "@/server/services/orders";
import { refreshTracking, sendToCourier } from "@/server/services/courier";
import { startOfDhakaDay } from "@/lib/dates";
import { bulkOrderTransitionError, type BulkOrderTarget } from "@/lib/order-status";

function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function createOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let createdOrderId: string;
  try {
    const { userId, storeId } = await requireActionActor("orders.create", { storeScoped: true });
    const payload = parseJson(formData.get("payload"));
    const parsed = createOrderSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Please check the order details.",
        fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    const data = parsed.data;
    const placedAt = startOfDhakaDay(data.placedAt ?? undefined) ?? new Date();

    const items: OrderLineInput[] = data.items.map((item) => ({
      variantId: item.variantId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineDiscount: item.lineDiscount,
    }));

    const order = await createOrder({
      storeId,
      customerId: data.customerId || null,
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      customerAltPhone: data.customerAltPhone ?? null,
      deliveryAddress: data.deliveryAddress,
      deliveryArea: data.deliveryArea ?? null,
      deliveryCity: data.deliveryCity ?? null,
      channelId: data.channelId,
      placedAt,
      items,
      orderDiscount: data.orderDiscount ? String(data.orderDiscount) : "0",
      shippingCharge: data.shippingCharge ? String(data.shippingCharge) : "0",
      packagingCharge: data.packagingCharge ? String(data.packagingCharge) : "0",
      codAmount: data.codAmount ? String(data.codAmount) : undefined,
      notes: data.notes ?? null,
      status: data.status ?? "PENDING",
      createdById: userId,
    });

    createdOrderId = order.id;
  } catch (error) {
    return toActionError(error);
  }

  revalidatePath("/orders");
  revalidatePath("/dashboard");
  redirect(`/orders/${createdOrderId}?created=1`);
}

const bulkOrderSchema = z.array(createOrderSchema).min(1).max(200);

export async function createBulkOrdersAction(
  _prev: ActionState,
  formData: FormData,
): Promise<
  ActionState<{
    created: { row: number; id: string; orderNumber: string }[];
    failed: { row: number; message: string }[];
  }>
> {
  let result: {
    created: { row: number; id: string; orderNumber: string }[];
    failed: { row: number; message: string }[];
  };
  try {
    const { userId, storeId } = await requireActionActor("orders.create", { storeScoped: true });
    const parsed = bulkOrderSchema.safeParse(parseJson(formData.get("payload")));
    if (!parsed.success) {
      return {
        ok: false,
        error:
          "Check the bulk rows — each row needs name, phone, address, channel and one product.",
      };
    }

    const created: { row: number; id: string; orderNumber: string }[] = [];
    const failed: { row: number; message: string }[] = [];

    for (const [index, data] of parsed.data.entries()) {
      try {
        const order = await createOrder({
          storeId,
          customerId: null,
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          customerAltPhone: data.customerAltPhone ?? null,
          deliveryAddress: data.deliveryAddress,
          deliveryArea: data.deliveryArea ?? null,
          deliveryCity: data.deliveryCity ?? null,
          channelId: data.channelId,
          placedAt: startOfDhakaDay(data.placedAt ?? undefined) ?? new Date(),
          items: data.items.map<OrderLineInput>((item) => ({
            variantId: item.variantId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineDiscount: item.lineDiscount,
          })),
          orderDiscount: data.orderDiscount ? String(data.orderDiscount) : "0",
          shippingCharge: data.shippingCharge ? String(data.shippingCharge) : "0",
          packagingCharge: data.packagingCharge ? String(data.packagingCharge) : "0",
          codAmount: data.codAmount ? String(data.codAmount) : undefined,
          notes: data.notes ?? null,
          status: data.status ?? "PENDING",
          createdById: userId,
        });
        created.push({ row: index + 1, id: order.id, orderNumber: order.orderNumber });
      } catch (error) {
        failed.push({ row: index + 1, message: error instanceof Error ? error.message : "Failed" });
      }
    }

    result = { created, failed };
  } catch (error) {
    return toActionError(error);
  }

  revalidatePath("/orders");
  revalidatePath("/dashboard");
  return {
    ok: true,
    data: result,
    message: `${result.created.length} order(s) created${result.failed.length ? `, ${result.failed.length} row(s) failed` : ""}. Stock reserved for successful rows.`,
  };
}

export async function confirmOrderAction(formData: FormData): Promise<void> {
  const { userId, storeId } = await requireActionActor("orders.status", { storeScoped: true });
  const orderId = String(formData.get("orderId") ?? "");
  await confirmOrder(orderId, userId);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  void storeId;
}

export async function cancelOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("orders.cancel", { storeScoped: true });
    const orderId = String(formData.get("orderId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (reason.length < 3) return { ok: false, error: "Give a short reason for cancelling." };
    await cancelOrder({ orderId, actorId: userId, reason: reason.slice(0, 500) });
    revalidatePath("/orders");
    revalidatePath(`/orders/${orderId}`);
    return { ok: true, data: undefined, message: "Order cancelled and reservation released." };
  } catch (error) {
    return toActionError(error);
  }
}

export type BulkStatusResult = {
  succeeded: { id: string; orderNumber: string }[];
  failed: { id: string; orderNumber: string; reason: string }[];
};

/** Bulk status changes intentionally support only workflow-safe transitions.
 * Dispatch and delivery continue through their physical handover/outcome flows.
 */
export async function bulkChangeOrderStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState<BulkStatusResult>> {
  const target = String(formData.get("targetStatus") ?? "");
  const orderIds = Array.from(new Set(formData.getAll("orderIds").map(String).filter(Boolean)));
  const reason = String(formData.get("reason") ?? "").trim();
  if (target !== "CONFIRMED" && target !== "CANCELLED") {
    return { ok: false, error: "Choose a supported workflow status." };
  }
  if (!orderIds.length || orderIds.length > 100)
    return { ok: false, error: "Select between 1 and 100 orders on this page." };
  if (target === "CANCELLED" && reason.length < 3)
    return { ok: false, error: "Provide a cancellation reason." };

  try {
    const { userId, storeId } = await requireActionActor(
      target === "CANCELLED" ? "orders.cancel" : "orders.status",
      { storeScoped: true },
    );
    const succeeded: BulkStatusResult["succeeded"] = [];
    const failed: BulkStatusResult["failed"] = [];
    const selectedOrders = await db.order.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, orderNumber: true, storeId: true, status: true, bookingStatus: true },
    });
    const byId = new Map(selectedOrders.map((order) => [order.id, order]));

    // Each order uses the existing transactional workflow independently. A
    // failure rolls back that order without losing successful peer changes.
    for (const id of orderIds) {
      const order = byId.get(id);
      if (!order) {
        failed.push({ id, orderNumber: id, reason: "Order not found." });
        continue;
      }
      if (order.storeId !== storeId) {
        failed.push({
          id,
          orderNumber: order.orderNumber,
          reason: "Order belongs to another store.",
        });
        continue;
      }
      const blocked = bulkOrderTransitionError({
        currentStatus: order.status,
        targetStatus: target as BulkOrderTarget,
        bookingStatus: order.bookingStatus,
      });
      if (blocked) {
        failed.push({ id, orderNumber: order.orderNumber, reason: blocked });
        continue;
      }
      try {
        if (target === "CONFIRMED") await confirmOrder(id, userId);
        else await cancelOrder({ orderId: id, actorId: userId, reason: reason.slice(0, 500) });
        succeeded.push({ id, orderNumber: order.orderNumber });
      } catch (error) {
        failed.push({
          id,
          orderNumber: order.orderNumber,
          reason: error instanceof Error ? error.message : "Status change failed.",
        });
      }
    }

    revalidatePath("/orders");
    revalidatePath("/dashboard");
    for (const item of succeeded) revalidatePath(`/orders/${item.id}`);
    return {
      ok: true,
      data: { succeeded, failed },
      message: `${succeeded.length} order(s) updated; ${failed.length} failed.`,
    };
  } catch (error) {
    return toActionError(error);
  }
}

export async function addOrderNoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("orders.update");
    const orderId = String(formData.get("orderId") ?? "");
    const note = String(formData.get("note") ?? "").trim();
    if (note.length < 2) return { ok: false, error: "Write a note first." };
    await db.orderNote.create({
      data: { orderId, note: note.slice(0, 2000), createdById: userId },
    });
    revalidatePath(`/orders/${orderId}`);
    return { ok: true, data: undefined, message: "Note added." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function recordDeliveryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("delivery.record", { storeScoped: true });
    const payload = parseJson(formData.get("payload"));
    const parsed = deliveryOutcomeSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Please check the delivery quantities.",
        fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      };
    }
    const result = await recordDeliveryOutcomes({
      orderId: parsed.data.orderId,
      actorId: userId,
      lines: parsed.data.lines,
      note: parsed.data.note ?? undefined,
    });
    revalidatePath("/orders");
    revalidatePath(`/orders/${parsed.data.orderId}`);
    return {
      ok: true,
      data: undefined,
      message: `Delivery recorded. Order is now ${result.status.replaceAll("_", " ").toLowerCase()}.`,
    };
  } catch (error) {
    return toActionError(error);
  }
}

export async function sendToCourierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { userId, storeId } = await requireActionActor("courier.book", { storeScoped: true });
    const orderIds = formData
      .getAll("orderIds")
      .map((value) => String(value))
      .filter((value) => value.length > 0);
    if (orderIds.length === 0) return { ok: false, error: "Select at least one order." };

    const outcomes = await sendToCourier({ orderIds, actorId: userId, storeId });
    const failures = outcomes.filter((outcome) => !outcome.ok);
    revalidatePath("/orders");
    for (const outcome of outcomes) revalidatePath(`/orders/${outcome.orderId}`);

    if (failures.length === 0) {
      return {
        ok: true,
        data: undefined,
        message: `Booked ${outcomes.length} parcel(s). Confirm dispatch after physical handover.`,
      };
    }
    return {
      ok: false,
      error: `${outcomes.length - failures.length} booked, ${failures.length} failed. ${failures
        .map((failure) => `${failure.orderNumber}: ${failure.message}`)
        .join(" | ")}`,
    };
  } catch (error) {
    return toActionError(error);
  }
}

export async function confirmDispatchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("courier.dispatch", { storeScoped: true });
    const orderId = String(formData.get("orderId") ?? "");
    await confirmDispatch({ orderId, actorId: userId });
    revalidatePath("/orders");
    revalidatePath(`/orders/${orderId}`);
    revalidatePath("/dashboard");
    return {
      ok: true,
      data: undefined,
      message: "Dispatch confirmed. Stock moved to courier custody.",
    };
  } catch (error) {
    return toActionError(error);
  }
}

export async function refreshTrackingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    await requireActionActor("orders.view");
    const bookingId = String(formData.get("bookingId") ?? "");
    const orderId = String(formData.get("orderId") ?? "");
    const result = await refreshTracking({ bookingId, source: "MANUAL" });
    if (orderId) revalidatePath(`/orders/${orderId}`);
    if (result.error) return { ok: false, error: result.error };
    return {
      ok: true,
      data: undefined,
      message: `Courier status: ${result.status ?? "unchanged"}.`,
    };
  } catch (error) {
    return toActionError(error);
  }
}
