import "server-only";

import { verifyWebhookSignature } from "@/lib/webhook";

import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { normalizeBdPhone } from "@/lib/phone";
import { formatMoney } from "@/lib/money";
import { writeAudit } from "@/server/services/audit";
import {
  createConsignment,
  fetchStatusByConsignmentId,
  SteadfastError,
  type SteadfastResult,
} from "@/server/integrations/steadfast/client";
import type {
  SteadfastCreateOrderRequest,
  SteadfastCreateOrderResponse,
  SteadfastStatusResponse,
} from "@/server/integrations/steadfast/types";

const PROVIDER_CODE = "steadfast";

export async function getActiveProvider() {
  const provider = await db.courierProvider.findUnique({ where: { code: PROVIDER_CODE } });
  if (!provider) throw new NotFoundError("Courier provider (seed the database first)");
  return provider;
}

export type BookingOutcome = {
  orderId: string;
  orderNumber: string;
  ok: boolean;
  message: string;
  consignmentId?: string | null;
  trackingCode?: string | null;
};

function buildBookingPayload(order: {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryArea: string | null;
  deliveryCity: string | null;
  codAmount: Prisma.Decimal;
  notes: string | null;
  items: { sku: string; quantity: number }[];
}): SteadfastCreateOrderRequest {
  const phone = normalizeBdPhone(order.customerPhone) ?? order.customerPhone;
  const addressParts = [
    order.deliveryAddress,
    order.deliveryArea,
    order.deliveryCity,
    "Bangladesh",
  ].filter((part) => Boolean(part && String(part).trim() !== ""));
  const address = addressParts.join(", ").slice(0, 490);
  const itemDescription = order.items
    .map((item) => `${item.sku} x${item.quantity}`)
    .join(", ")
    .slice(0, 250);

  return {
    invoice: order.orderNumber,
    recipient_name: order.customerName.slice(0, 100),
    recipient_phone: phone,
    recipient_address: address,
    cod_amount: Number(formatMoney(order.codAmount, 0).replace(/,/g, "")),
    note: (order.notes ?? "").slice(0, 480) || undefined,
    item_description: itemDescription || undefined,
    total_lot: order.items.reduce((total, item) => total + item.quantity, 0),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof SteadfastError) return error.message;
  if (error instanceof Error) return error.message;
  return "The courier request failed.";
}

async function bookSingleOrder(input: {
  orderId: string;
  actorId: string;
  storeId: string;
  providerId: string;
}): Promise<BookingOutcome> {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      orderNumber: true,
      storeId: true,
      status: true,
      customerName: true,
      customerPhone: true,
      deliveryAddress: true,
      deliveryArea: true,
      deliveryCity: true,
      codAmount: true,
      notes: true,
      bookingStatus: true,
      items: { select: { sku: true, quantity: true } },
      reservations: { select: { status: true } },
    },
  });

  if (!order) throw new NotFoundError("Order");
  if (order.storeId !== input.storeId) throw new ConflictError("That order belongs to another store.");
  if (order.bookingStatus === "BOOKED") {
    throw new ConflictError("This order is already booked with the courier.");
  }
  if (order.status !== "CONFIRMED" && order.status !== "PENDING") {
    throw new ConflictError("Only confirmed orders can be sent to the courier.");
  }
  if (!order.reservations.some((reservation) => reservation.status === "ACTIVE")) {
    throw new ConflictError("This order has no active stock reservation.");
  }

  const payload = buildBookingPayload(order);
  const attemptNumber =
    (await db.courierBookingAttempt.count({ where: { orderId: order.id } })) + 1;
  const idempotencyKey = `${order.id}#${attemptNumber}`;

  const attempt = await db.courierBookingAttempt.create({
    data: {
      orderId: order.id,
      providerId: input.providerId,
      attemptNumber,
      idempotencyKey,
      requestPayload: payload as unknown as Prisma.InputJsonValue,
      result: "FAILED",
      requestedById: input.actorId,
    },
  });

  let result: SteadfastResult<SteadfastCreateOrderResponse> | null = null;
  try {
    result = await createConsignment(payload);
    const consignment = result.body?.consignment;

    if (!result.ok || !consignment?.consignment_id) {
      const message =
        (typeof result.body?.message === "string" && result.body.message) ||
        `Steadfast did not return a consignment (HTTP ${result.httpStatus}).`;
      await db.courierBookingAttempt.update({
        where: { id: attempt.id },
        data: {
          result: "FAILED",
          responseStatus: result.httpStatus,
          responseBody: (result.body ?? { raw: result.raw }) as unknown as Prisma.InputJsonValue,
          errorMessage: message.slice(0, 500),
          durationMs: result.durationMs,
        },
      });
      // Booking failure keeps the order and its reservation untouched.
      await writeAudit(db, {
        actorId: input.actorId,
        action: "courier.booking_failed",
        entityType: "Order",
        entityId: order.id,
        storeId: order.storeId,
        metadata: { message, attemptNumber },
      });
      return { orderId: order.id, orderNumber: order.orderNumber, ok: false, message };
    }

    const consignmentId = String(consignment.consignment_id);
    const trackingCode = consignment.tracking_code ? String(consignment.tracking_code) : null;
    const trackingLink = (consignment as Record<string, unknown>).tracking_link;

    await db.$transaction(async (tx) => {
      await tx.courierBookingAttempt.update({
        where: { id: attempt.id },
        data: {
          result: "SUCCESS",
          responseStatus: result!.httpStatus,
          responseBody: (result!.body ?? {}) as unknown as Prisma.InputJsonValue,
          durationMs: result!.durationMs,
        },
      });

      const booking = await tx.courierBooking.create({
        data: {
          orderId: order.id,
          providerId: input.providerId,
          consignmentId,
          trackingCode,
          trackingLink: typeof trackingLink === "string" ? trackingLink : null,
          status: "BOOKED",
          latestCourierStatus: typeof consignment.status === "string" ? consignment.status : "in_review",
          latestStatusAt: new Date(),
          rawBookingResponse: (consignment as unknown as Prisma.InputJsonValue) ?? undefined,
          bookedById: input.actorId,
        },
      });

      await tx.courierTrackingEvent.create({
        data: {
          bookingId: booking.id,
          consignmentId,
          status: typeof consignment.status === "string" ? consignment.status : "in_review",
          message: "Consignment created with Steadfast",
          occurredAt: new Date(),
          source: "MANUAL",
          eventHash: createHash("sha256")
            .update(`${booking.id}:created:${consignmentId}`)
            .digest("hex"),
          raw: consignment as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.order.update({
        where: { id: order.id },
        data: {
          bookingStatus: "BOOKED",
          courierProviderId: input.providerId,
          courierConsignmentId: consignmentId,
          courierTrackingCode: trackingCode,
          bookedAt: new Date(),
          status: "READY_TO_DISPATCH",
          updatedById: input.actorId,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: "READY_TO_DISPATCH",
          note: `Courier booking successful (${consignmentId}). Stock is still in the store until dispatch is confirmed.`,
          changedById: input.actorId,
        },
      });

      await writeAudit(tx, {
        actorId: input.actorId,
        action: "courier.book",
        entityType: "Order",
        entityId: order.id,
        storeId: order.storeId,
        after: { consignmentId, trackingCode },
      });
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      ok: true,
      message: `Booked. Consignment ${consignmentId}${trackingCode ? ` / ${trackingCode}` : ""}.`,
      consignmentId,
      trackingCode,
    };
  } catch (error) {
    const message = errorMessage(error);
    const httpStatus = error instanceof SteadfastError ? error.httpStatus ?? null : null;
    await db.courierBookingAttempt.update({
      where: { id: attempt.id },
      data: {
        result: "FAILED",
        responseStatus: httpStatus,
        errorMessage: message.slice(0, 500),
        durationMs: result?.durationMs ?? null,
      },
    });
    return { orderId: order.id, orderNumber: order.orderNumber, ok: false, message };
  }
}

/** Books one or many orders. Each order is independent: partial success is normal. */
export async function sendToCourier(input: {
  orderIds: string[];
  actorId: string;
  storeId: string;
}): Promise<BookingOutcome[]> {
  if (input.orderIds.length === 0) throw new ConflictError("Select at least one order.");
  const provider = await getActiveProvider();
  const outcomes: BookingOutcome[] = [];
  for (const orderId of input.orderIds) {
    try {
      outcomes.push(
        await bookSingleOrder({
          orderId,
          actorId: input.actorId,
          storeId: input.storeId,
          providerId: provider.id,
        }),
      );
    } catch (error) {
      outcomes.push({
        orderId,
        orderNumber: "—",
        ok: false,
        message: errorMessage(error),
      });
    }
  }
  return outcomes;
}

/** Pulls the current provider status. Courier status is read-only for staff. */
export async function refreshTracking(input: {
  bookingId: string;
  actorId?: string | null;
  source?: "SYNC" | "MANUAL";
}): Promise<{ status: string | null; updated: boolean; error?: string }> {
  const booking = await db.courierBooking.findUnique({
    where: { id: input.bookingId },
    select: { id: true, consignmentId: true, latestCourierStatus: true, orderId: true },
  });
  if (!booking) throw new NotFoundError("Courier booking");
  if (!booking.consignmentId) return { status: null, updated: false, error: "No consignment id stored." };

  try {
    const result = await fetchStatusByConsignmentId(booking.consignmentId);
    const body = (result.body ?? {}) as SteadfastStatusResponse;
    const status =
      typeof body.delivery_status === "string"
        ? body.delivery_status
        : typeof body.status === "string"
          ? body.status
          : null;

    if (!status) {
      return { status: null, updated: false, error: "The courier returned no delivery status." };
    }

    const returnStatus = typeof body.return_status === "string" ? body.return_status : null;
    const message = returnStatus ? `${status} (${returnStatus})` : status;
    const eventHash = createHash("sha256")
      .update(`${booking.id}:${status}:${returnStatus ?? ""}:${new Date().toISOString().slice(0, 16)}`)
      .digest("hex");

    const updated = status !== booking.latestCourierStatus;
    await db.$transaction(async (tx) => {
      await tx.courierTrackingEvent.createMany({
        data: [
          {
            bookingId: booking.id,
            consignmentId: booking.consignmentId,
            status,
            message,
            occurredAt: new Date(),
            source: input.source === "SYNC" ? "SYNC" : "MANUAL",
            eventHash,
            raw: body as unknown as Prisma.InputJsonValue,
          },
        ],
        skipDuplicates: true,
      });

      if (updated) {
        await tx.courierBooking.update({
          where: { id: booking.id },
          data: {
            latestCourierStatus: status,
            latestStatusAt: new Date(),
            lastSyncedAt: new Date(),
          },
        });
      } else {
        await tx.courierBooking.update({
          where: { id: booking.id },
          data: { lastSyncedAt: new Date() },
        });
      }

      // Courier status never changes inventory. It is informational only.
      await writeAudit(tx, {
        actorId: input.actorId ?? null,
        action: "courier.tracking_refresh",
        entityType: "CourierBooking",
        entityId: booking.id,
        metadata: { status, previous: booking.latestCourierStatus },
      });
    });

    return { status, updated };
  } catch (error) {
    return { status: null, updated: false, error: errorMessage(error) };
  }
}

export { verifyWebhookSignature } from "@/lib/webhook";

/** Stores the raw webhook event idempotently, then applies the status update. */
export async function handleSteadfastWebhook(input: {
  rawBody: string;
  headers: Headers;
}): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const verification = verifyWebhookSignature(input);
  if (!verification.authorized) {
    return { httpStatus: 401, body: { status: "error", message: verification.reason ?? "Unauthorized" } };
  }

  const provider = await db.courierProvider.findUnique({ where: { code: PROVIDER_CODE } });
  if (!provider) return { httpStatus: 500, body: { status: "error", message: "Provider not configured" } };

  const eventKey =
    input.headers.get("idempotency-key")?.trim() ||
    createHash("sha256").update(input.rawBody).digest("hex");

  const existing = await db.courierWebhookEvent.findUnique({ where: { eventKey }, select: { id: true } });
  if (existing) {
    return { httpStatus: 200, body: { status: "success", duplicate: true } };
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(input.rawBody) as Record<string, unknown>;
  } catch {
    return { httpStatus: 400, body: { status: "error", message: "Invalid JSON body" } };
  }

  const notificationType =
    typeof payload.notification_type === "string" ? payload.notification_type : "delivery_status";
  const consignmentId =
    payload.consignment_id !== undefined && payload.consignment_id !== null
      ? String(payload.consignment_id)
      : null;
  const invoice = typeof payload.invoice === "string" ? payload.invoice : null;
  const statusValue =
    typeof payload.status === "string"
      ? payload.status
      : typeof payload.delivery_status === "string"
        ? payload.delivery_status
        : null;

  const event = await db.courierWebhookEvent.create({
    data: {
      providerId: provider.id,
      eventKey,
      notificationType,
      consignmentId,
      invoice,
      status: statusValue,
      payload: payload as Prisma.InputJsonValue,
      signatureValid: verification.signatureValid,
    },
  });

  try {
    await applyWebhookEvent(event.id);
  } catch (error) {
    await db.courierWebhookEvent.update({
      where: { id: event.id },
      data: { processingError: errorMessage(error).slice(0, 500) },
    });
    // Still acknowledge: Steadfast retries 5xx but not 4xx, and the event is stored.
    return { httpStatus: 200, body: { status: "success", stored: true, processed: false } };
  }

  return { httpStatus: 200, body: { status: "success" } };
}

export async function applyWebhookEvent(eventId: string): Promise<void> {
  const event = await db.courierWebhookEvent.findUnique({ where: { id: eventId } });
  if (!event || event.processedAt) return;

  const booking = await db.courierBooking.findFirst({
    where: {
      ...(event.consignmentId
        ? { consignmentId: event.consignmentId }
        : event.invoice
          ? { order: { orderNumber: event.invoice } }
          : { id: "__none__" }),
    },
    select: { id: true, latestCourierStatus: true },
  });

  if (!booking) {
    await db.courierWebhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date(), processingError: "No matching courier booking." },
    });
    return;
  }

  if (event.status) {
    const updatedAt = new Date(
      typeof (event.payload as Record<string, unknown>).updated_at === "string"
        ? ((event.payload as Record<string, unknown>).updated_at as string).replace(" ", "T")
        : Date.now(),
    );
    const occurredAt = Number.isNaN(updatedAt.getTime()) ? new Date() : updatedAt;

    const eventHash = createHash("sha256")
      .update(`${booking.id}:${event.status}:${occurredAt.toISOString()}:${event.eventKey}`)
      .digest("hex");

    await db.$transaction(async (tx) => {
      await tx.courierTrackingEvent.createMany({
        data: [
          {
            bookingId: booking.id,
            consignmentId: event.consignmentId,
            status: event.status!,
            message:
              typeof (event.payload as Record<string, unknown>).tracking_message === "string"
                ? ((event.payload as Record<string, unknown>).tracking_message as string).slice(0, 500)
                : event.notificationType,
            occurredAt,
            source: "WEBHOOK",
            eventHash,
            raw: event.payload as Prisma.InputJsonValue,
          },
        ],
        skipDuplicates: true,
      });

      // Only newer events may overwrite the stored status.
      const latest = await tx.courierTrackingEvent.findFirst({
        where: { bookingId: booking.id },
        orderBy: { occurredAt: "desc" },
        select: { status: true, occurredAt: true },
      });
      if (latest) {
        await tx.courierBooking.update({
          where: { id: booking.id },
          data: { latestCourierStatus: latest.status, latestStatusAt: latest.occurredAt },
        });
      }

      await tx.courierWebhookEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date() },
      });
    });
    return;
  }

  await db.courierWebhookEvent.update({
    where: { id: event.id },
    data: { processedAt: new Date(), processingError: "Event carried no status field." },
  });
}

export async function recentWebhookEvents(limit = 20) {
  return db.courierWebhookEvent.findMany({
    orderBy: { receivedAt: "desc" },
    take: limit,
    select: {
      id: true,
      notificationType: true,
      consignmentId: true,
      invoice: true,
      status: true,
      receivedAt: true,
      processedAt: true,
      processingError: true,
    },
  });
}
