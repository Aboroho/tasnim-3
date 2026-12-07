"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ConflictError, ValidationError } from "@/server/errors";
import { db } from "@/server/db";
import { adjustStock, transferIn, transferOut } from "@/server/services/inventory";
import { nextFormattedNumber } from "@/server/services/orders";
import { writeAudit } from "@/server/services/audit";

export async function adjustStockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId, storeId } = await requireActionActor("adjustments.create", { storeScoped: true });
    const parsed = z
      .object({
        variantId: z.string().min(1, "Select a variant."),
        quantity: z.coerce.number().int().refine((value) => value !== 0, "Quantity cannot be zero."),
        reason: z.string().trim().min(3, "Give a reason for the adjustment.").max(200),
        note: z.string().trim().max(500).optional().nullable(),
      })
      .safeParse({
        variantId: formData.get("variantId"),
        quantity: formData.get("quantity"),
        reason: formData.get("reason"),
        note: formData.get("note"),
      });
    if (!parsed.success) {
      throw new ValidationError("Check the adjustment details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    }

    await db.$transaction(async (tx) => {
      await adjustStock(tx, {
        storeId,
        variantId: parsed.data.variantId,
        quantityDelta: parsed.data.quantity,
        reason: parsed.data.reason,
        note: parsed.data.note ?? undefined,
        createdById: userId,
      });
      await writeAudit(tx, {
        actorId: userId,
        action: "inventory.adjust",
        entityType: "ProductVariant",
        entityId: parsed.data.variantId,
        storeId,
        after: { quantity: parsed.data.quantity, reason: parsed.data.reason },
      });
    });

    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Stock adjusted." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let transferId: string;
  try {
    const { userId, storeId } = await requireActionActor("transfers.create", { storeScoped: true });
    const parsed = z
      .object({
        fromStoreId: z.string().min(1),
        toStoreId: z.string().min(1),
        note: z.string().trim().max(500).optional().nullable(),
        items: z
          .array(z.object({ variantId: z.string().min(1), quantity: z.coerce.number().int().min(1) }))
          .min(1, "Add at least one item."),
      })
      .safeParse(JSON.parse(String(formData.get("payload") ?? "null")));
    if (!parsed.success) {
      throw new ValidationError("Check the transfer details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    }
    if (parsed.data.fromStoreId === parsed.data.toStoreId) {
      throw new ConflictError("Choose two different stores.");
    }
    if (parsed.data.fromStoreId !== storeId) {
      throw new ConflictError("A transfer must start from your active store.");
    }

    transferId = await db.$transaction(async (tx) => {
      const transferNumber = await nextFormattedNumber(tx, "transfers", "TRF", 5);
      const transfer = await tx.stockTransfer.create({
        data: {
          transferNumber,
          fromStoreId: parsed.data.fromStoreId,
          toStoreId: parsed.data.toStoreId,
          status: "DRAFT",
          note: parsed.data.note ?? null,
          createdById: userId,
          items: {
            createMany: {
              data: parsed.data.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
            },
          },
        },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: "transfer.create",
        entityType: "StockTransfer",
        entityId: transfer.id,
        storeId: parsed.data.fromStoreId,
        after: { transferNumber, items: parsed.data.items },
      });
      return transfer.id;
    });
  } catch (error) {
    return toActionError(error);
  }
  revalidatePath("/inventory/transfers");
  redirect(`/inventory/transfers/${transferId}`);
}

export async function dispatchTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId, storeId } = await requireActionActor("transfers.create", { storeScoped: true });
    const transferId = String(formData.get("transferId") ?? "");
    await db.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        select: { id: true, status: true, fromStoreId: true, items: { select: { variantId: true, quantity: true } } },
      });
      if (!transfer) throw new ConflictError("Transfer not found.");
      if (transfer.fromStoreId !== storeId) throw new ConflictError("This transfer belongs to another store.");
      if (transfer.status !== "DRAFT") throw new ConflictError("Only draft transfers can be dispatched.");

      for (const item of transfer.items) {
        await transferOut(tx, {
          fromStoreId: transfer.fromStoreId,
          variantId: item.variantId,
          quantity: item.quantity,
          transferId: transfer.id,
          createdById: userId,
        });
      }
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: "IN_TRANSIT", dispatchedAt: new Date() },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: "transfer.dispatch",
        entityType: "StockTransfer",
        entityId: transfer.id,
        storeId: transfer.fromStoreId,
      });
    });
    revalidatePath(`/inventory/transfers/${transferId}`);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Transfer dispatched. Stock is in transit." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function receiveTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId, storeId } = await requireActionActor("transfers.receive", { storeScoped: true });
    const transferId = String(formData.get("transferId") ?? "");
    await db.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        select: {
          id: true,
          status: true,
          fromStoreId: true,
          toStoreId: true,
          items: { select: { id: true, variantId: true, quantity: true } },
        },
      });
      if (!transfer) throw new ConflictError("Transfer not found.");
      if (transfer.toStoreId !== storeId) throw new ConflictError("Only the destination store can receive this transfer.");
      if (transfer.status !== "IN_TRANSIT") throw new ConflictError("Only in-transit transfers can be received.");

      for (const item of transfer.items) {
        await transferIn(tx, {
          fromStoreId: transfer.fromStoreId,
          toStoreId: transfer.toStoreId,
          variantId: item.variantId,
          quantity: item.quantity,
          transferId: transfer.id,
          createdById: userId,
        });
        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { receivedQuantity: item.quantity },
        });
      }
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: "RECEIVED", receivedAt: new Date(), receivedById: userId },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: "transfer.receive",
        entityType: "StockTransfer",
        entityId: transfer.id,
        storeId: transfer.toStoreId,
      });
    });
    revalidatePath(`/inventory/transfers/${transferId}`);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Transfer received into this store." };
  } catch (error) {
    return toActionError(error);
  }
}
