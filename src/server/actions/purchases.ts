"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ValidationError } from "@/server/errors";
import {
  confirmPurchase,
  createPurchase,
  createSupplier,
  receivePurchase,
} from "@/server/services/purchases";
import { startOfDhakaDay } from "@/lib/dates";

const purchaseSchema = z.object({
  supplierId: z.string().min(1, "Select a supplier."),
  purchaseDate: z.string().min(10, "Select a purchase date."),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        orderedQty: z.coerce.number().int().min(1),
        unitCost: z.coerce.string().min(1),
      }),
    )
    .min(1, "Add at least one product line."),
  additionalCosts: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        amount: z.coerce.string().min(1),
        type: z.enum(["DIRECT", "SHARED"]),
        allocationMethod: z.enum(["BY_VALUE", "BY_QUANTITY", "EQUAL", "MANUAL"]),
        includeInValuation: z.boolean(),
        manualAllocations: z.record(z.string(), z.string()).optional(),
      }),
    )
    .default([]),
});

export async function createPurchaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let purchaseId: string;
  try {
    const { userId, storeId } = await requireActionActor("purchases.create", { storeScoped: true });
    const parsed = purchaseSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "null")));
    if (!parsed.success) {
      throw new ValidationError("Check the purchase details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    }
    const purchaseDate = startOfDhakaDay(parsed.data.purchaseDate);
    if (!purchaseDate) throw new ValidationError("Enter a valid purchase date.");

    const purchase = await createPurchase({
      supplierId: parsed.data.supplierId,
      storeId,
      purchaseDate,
      notes: parsed.data.notes ?? null,
      items: parsed.data.items,
      additionalCosts: parsed.data.additionalCosts.map((cost) => ({
        label: cost.label,
        amount: cost.amount,
        type: cost.type,
        allocationMethod: cost.allocationMethod,
        includeInValuation: cost.includeInValuation,
        manualAllocations: cost.manualAllocations,
      })),
      createdById: userId,
    });
    purchaseId = purchase.id;
  } catch (error) {
    return toActionError(error);
  }
  revalidatePath("/purchases");
  redirect(`/purchases/${purchaseId}`);
}

export async function confirmPurchaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("purchases.confirm");
    const purchaseId = String(formData.get("purchaseId") ?? "");
    await confirmPurchase(purchaseId, userId);
    revalidatePath("/purchases");
    revalidatePath(`/purchases/${purchaseId}`);
    return { ok: true, data: undefined, message: "Purchase confirmed. You can now receive stock." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function receivePurchaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId, storeId } = await requireActionActor("purchases.receive", { storeScoped: true });
    const purchaseId = String(formData.get("purchaseId") ?? "").trim();
    if (!purchaseId) throw new ValidationError("Purchase is required.");
    const parsed = z
      .object({
        note: z.string().trim().max(500).optional().nullable(),
        lines: z
          .array(
            z.object({
              purchaseItemId: z.string().min(1),
              quantity: z.coerce.number().int().min(0),
              discrepancyNote: z.string().trim().max(200).optional().nullable(),
            }),
          )
          .min(1),
      })
      .safeParse(JSON.parse(String(formData.get("payload") ?? "null")));
    if (!parsed.success) throw new ValidationError("Check the received quantities.");

    const receipt = await receivePurchase({
      purchaseId,
      storeId,
      actorId: userId,
      note: parsed.data.note ?? undefined,
      lines: parsed.data.lines
        .filter((line) => line.quantity > 0)
        .map((line) => ({
          purchaseItemId: line.purchaseItemId,
          quantity: line.quantity,
          discrepancyNote: line.discrepancyNote ?? undefined,
        })),
    });
    revalidatePath(`/purchases/${purchaseId}`);
    revalidatePath("/purchases");
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: `Receipt ${receipt.receiptNumber} recorded. Inventory updated.` };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createSupplierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("purchases.create");
    const parsed = z
      .object({
        name: z.string().trim().min(2, "Supplier name is required.").max(120),
        contactName: z.string().trim().max(120).optional().nullable(),
        phone: z.string().trim().max(30).optional().nullable(),
        email: z.string().trim().max(120).optional().nullable(),
        address: z.string().trim().max(300).optional().nullable(),
        country: z.string().trim().max(60).optional().nullable(),
        notes: z.string().trim().max(1000).optional().nullable(),
      })
      .safeParse({
        name: formData.get("name"),
        contactName: formData.get("contactName"),
        phone: formData.get("phone"),
        email: formData.get("email"),
        address: formData.get("address"),
        country: formData.get("country"),
        notes: formData.get("notes"),
      });
    if (!parsed.success) throw new ValidationError("Check the supplier details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

    await createSupplier({ ...parsed.data, actorId: userId });
    revalidatePath("/suppliers");
    return { ok: true, data: undefined, message: "Supplier saved." };
  } catch (error) {
    return toActionError(error);
  }
}
