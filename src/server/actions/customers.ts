"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ValidationError } from "@/server/errors";
import { db } from "@/server/db";
import { normalizeBdPhone } from "@/lib/phone";
import { writeAudit } from "@/server/services/audit";

export async function saveCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor(formData.get("customerId") ? "customers.update" : "customers.create");
    const parsed = z
      .object({
        customerId: z.string().optional(),
        name: z.string().trim().min(2, "Customer name is required.").max(120),
        primaryPhone: z.string().trim().min(6, "Phone is required."),
        altPhone: z.string().trim().max(20).optional().nullable(),
        email: z.string().trim().max(120).optional().nullable(),
        notes: z.string().trim().max(1000).optional().nullable(),
        address: z.string().trim().max(500).optional().nullable(),
        area: z.string().trim().max(120).optional().nullable(),
        city: z.string().trim().max(120).optional().nullable(),
      })
      .safeParse({
        customerId: formData.get("customerId") || undefined,
        name: formData.get("name"),
        primaryPhone: formData.get("primaryPhone"),
        altPhone: formData.get("altPhone"),
        email: formData.get("email"),
        notes: formData.get("notes"),
        address: formData.get("address"),
        area: formData.get("area"),
        city: formData.get("city"),
      });
    if (!parsed.success) throw new ValidationError("Check the customer details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

    const phone = normalizeBdPhone(parsed.data.primaryPhone);
    if (!phone) throw new ValidationError("Enter a valid Bangladeshi mobile number (01XXXXXXXXX).");

    const clash = await db.customer.findFirst({
      where: { primaryPhone: phone, ...(parsed.data.customerId ? { id: { not: parsed.data.customerId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ValidationError("Another customer already uses that phone number.");

    let customerId = parsed.data.customerId;
    await db.$transaction(async (tx) => {
      if (customerId) {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            name: parsed.data.name,
            primaryPhone: phone,
            altPhone: parsed.data.altPhone ? normalizeBdPhone(parsed.data.altPhone) : null,
            email: parsed.data.email || null,
            notes: parsed.data.notes || null,
          },
        });

        if (parsed.data.address) {
          const existing = await tx.customerAddress.findFirst({
            where: { customerId, isDefault: true },
            select: { id: true },
          });
          if (existing) {
            await tx.customerAddress.update({
              where: { id: existing.id },
              data: {
                address: parsed.data.address,
                area: parsed.data.area ?? null,
                city: parsed.data.city ?? null,
              },
            });
          } else {
            await tx.customerAddress.create({
              data: {
                customerId,
                label: "Primary",
                address: parsed.data.address,
                area: parsed.data.area ?? null,
                city: parsed.data.city ?? null,
                isDefault: true,
              },
            });
          }
        }
      } else {
        const customer = await tx.customer.create({
          data: {
            name: parsed.data.name,
            primaryPhone: phone,
            altPhone: parsed.data.altPhone ? normalizeBdPhone(parsed.data.altPhone) : null,
            email: parsed.data.email || null,
            notes: parsed.data.notes || null,
            ...(parsed.data.address
              ? {
                  addresses: {
                    create: {
                      label: "Primary",
                      address: parsed.data.address,
                      area: parsed.data.area ?? null,
                      city: parsed.data.city ?? null,
                      isDefault: true,
                    },
                  },
                }
              : {}),
          },
        });
        customerId = customer.id;
      }
      await writeAudit(tx, {
        actorId: userId,
        action: parsed.data.customerId ? "customer.update" : "customer.create",
        entityType: "Customer",
        entityId: customerId,
        after: { name: parsed.data.name, phone },
      });
    });

    revalidatePath("/customers");
    if (customerId) revalidatePath(`/customers/${customerId}`);
    return { ok: true, data: undefined, message: "Customer saved." };
  } catch (error) {
    return toActionError(error);
  }
}
