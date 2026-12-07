"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ValidationError } from "@/server/errors";
import {
  adminResetPassword,
  createPasswordResetLink,
  createUser,
  updateRolePermissions,
  updateUserAccess,
  upsertAttribute,
  upsertChannel,
  upsertEmployee,
  upsertStore,
} from "@/server/services/settings";
import { setSetting } from "@/server/services/dashboard";
import { SETTING_KEYS } from "@/lib/settings";
import { db } from "@/server/db";
import { writeAudit } from "@/server/services/audit";

function stringList(formData: FormData, key: string): string[] {
  return formData.getAll(key).map((value) => String(value)).filter(Boolean);
}

export async function createUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("users.manage");
    const parsed = z
      .object({
        name: z.string().trim().min(2, "Name is required.").max(120),
        email: z.string().trim().email("Enter a valid email."),
        phone: z.string().trim().max(30).optional().nullable(),
        password: z.string().min(8, "Use at least 8 characters."),
      })
      .safeParse({
        name: formData.get("name"),
        email: formData.get("email"),
        phone: formData.get("phone"),
        password: formData.get("password"),
      });
    if (!parsed.success) throw new ValidationError("Check the user details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

    await createUser({
      ...parsed.data,
      phone: parsed.data.phone ?? null,
      roleIds: stringList(formData, "roleIds"),
      storeIds: stringList(formData, "storeIds"),
      actorId: userId,
    });
    revalidatePath("/settings/users");
    return { ok: true, data: undefined, message: "User created. They must change the password at first sign-in." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateUserAccessAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("users.manage");
    await updateUserAccess({
      userId: String(formData.get("targetUserId") ?? ""),
      roleIds: stringList(formData, "roleIds"),
      storeIds: stringList(formData, "storeIds"),
      status: formData.get("status") === "INACTIVE" ? "INACTIVE" : "ACTIVE",
      actorId: userId,
    });
    revalidatePath("/settings/users");
    return { ok: true, data: undefined, message: "Access updated." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function resetUserPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("users.manage");
    const targetUserId = String(formData.get("targetUserId") ?? "");
    const password = String(formData.get("password") ?? "");
    if (formData.get("mode") === "link") {
      const link = await createPasswordResetLink(targetUserId, userId);
      revalidatePath("/settings/users");
      return { ok: true, data: undefined, message: `One-time reset link (valid 1 hour): ${link}` };
    }
    await adminResetPassword({ userId: targetUserId, password, actorId: userId });
    revalidatePath("/settings/users");
    return { ok: true, data: undefined, message: "Password reset. All sessions were signed out." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateRolePermissionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("roles.manage");
    await updateRolePermissions({
      roleId: String(formData.get("roleId") ?? ""),
      permissionKeys: stringList(formData, "permissionKeys"),
      actorId: userId,
    });
    revalidatePath("/settings/roles");
    return { ok: true, data: undefined, message: "Role permissions updated." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertStoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("stores.manage");
    const parsed = z
      .object({
        id: z.string().optional(),
        code: z.string().trim().min(2).max(12),
        name: z.string().trim().min(2).max(80),
        address: z.string().trim().max(300).optional().nullable(),
        phone: z.string().trim().max(30).optional().nullable(),
        isActive: z.boolean(),
      })
      .safeParse({
        id: formData.get("id") || undefined,
        code: formData.get("code"),
        name: formData.get("name"),
        address: formData.get("address"),
        phone: formData.get("phone"),
        isActive: formData.get("isActive") !== "false",
      });
    if (!parsed.success) throw new ValidationError("Check the store details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    await upsertStore({ ...parsed.data, actorId: userId });
    revalidatePath("/settings");
    return { ok: true, data: undefined, message: "Store saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertChannelAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("settings.manage");
    await upsertChannel({
      id: formData.get("id") ? String(formData.get("id")) : undefined,
      name: String(formData.get("name") ?? ""),
      code: String(formData.get("code") ?? ""),
      isActive: formData.get("isActive") !== "false",
      actorId: userId,
    });
    revalidatePath("/settings");
    return { ok: true, data: undefined, message: "Sales channel saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertAttributeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("products.create");
    await upsertAttribute({
      id: formData.get("id") ? String(formData.get("id")) : undefined,
      name: String(formData.get("name") ?? ""),
      code: String(formData.get("code") ?? ""),
      values: String(formData.get("values") ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      actorId: userId,
    });
    revalidatePath("/settings");
    return { ok: true, data: undefined, message: "Attribute saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("employees.manage");
    await upsertEmployee({
      id: formData.get("id") ? String(formData.get("id")) : undefined,
      code: String(formData.get("code") ?? ""),
      fullName: String(formData.get("fullName") ?? ""),
      phone: formData.get("phone") ? String(formData.get("phone")) : null,
      designation: formData.get("designation") ? String(formData.get("designation")) : null,
      storeId: formData.get("storeId") ? String(formData.get("storeId")) : null,
      userId: formData.get("userId") ? String(formData.get("userId")) : null,
      isActive: formData.get("isActive") !== "false",
      actorId: userId,
    });
    revalidatePath("/employees");
    return { ok: true, data: undefined, message: "Employee saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("settings.manage");
    const updates: { key: string; value: string }[] = [];
    for (const key of Object.values(SETTING_KEYS)) {
      const raw = formData.get(`setting:${key}`);
      if (raw !== null) updates.push({ key, value: String(raw).trim() });
    }
    if (updates.length === 0) return { ok: false, error: "Nothing to save." };

    for (const update of updates) {
      await setSetting(update.key, update.value, userId);
    }
    await db.$transaction(async (tx) => {
      await writeAudit(tx, {
        actorId: userId,
        action: "settings.update",
        entityType: "SystemSetting",
        after: updates,
      });
    });
    revalidatePath("/settings");
    return { ok: true, data: undefined, message: "Settings saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("products.create");
    const name = String(formData.get("name") ?? "").trim();
    if (name.length < 2) return { ok: false, error: "Enter a category name." };
    const category = await db.category.upsert({
      where: { name },
      create: { name },
      update: {},
    });
    await db.$transaction(async (tx) => {
      await writeAudit(tx, {
        actorId: userId,
        action: "category.upsert",
        entityType: "Category",
        entityId: category.id,
        after: { name },
      });
    });
    revalidatePath("/settings/catalog");
    revalidatePath("/products/new");
    return { ok: true, data: undefined, message: "Category saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertBrandAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("products.create");
    const name = String(formData.get("name") ?? "").trim();
    if (name.length < 2) return { ok: false, error: "Enter a brand name." };
    const brand = await db.brand.upsert({ where: { name }, create: { name }, update: {} });
    await db.$transaction(async (tx) => {
      await writeAudit(tx, {
        actorId: userId,
        action: "brand.upsert",
        entityType: "Brand",
        entityId: brand.id,
        after: { name },
      });
    });
    revalidatePath("/settings/catalog");
    revalidatePath("/products/new");
    return { ok: true, data: undefined, message: "Brand saved." };
  } catch (error) {
    return toActionError(error);
  }
}
