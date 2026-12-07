"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuthContext } from "@/server/auth/context";
import { authenticate, selectActiveStore } from "@/server/services/auth";
import { destroyCurrentSession, revokeAllSessionsForUser } from "@/server/auth/session";
import { hashPassword, passwordProblems, verifyPassword } from "@/server/auth/password";
import { db } from "@/server/db";
import { toActionError, type ActionState } from "@/server/errors";
import { writeAudit } from "@/server/services/audit";

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const parsed = z
      .object({ email: z.string().trim().email("Enter a valid email."), password: z.string().min(1, "Enter your password.") })
      .safeParse({ email: formData.get("email"), password: formData.get("password") });

    if (!parsed.success) {
      return { ok: false, error: "Enter your email and password.", fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> };
    }

    const headerList = await headers();
    const ip = headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const result = await authenticate({
      email: parsed.data.email,
      password: parsed.data.password,
      ip,
      userAgent: headerList.get("user-agent"),
    });
    if (!result.ok) return { ok: false, error: result.error };
    redirect(result.redirectTo);
  } catch (error) {
    if ((error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return toActionError(error);
  }
}

export async function logoutAction(): Promise<void> {
  await destroyCurrentSession();
  redirect("/login");
}

export async function selectStoreAction(formData: FormData): Promise<void> {
  const context = await getAuthContext();
  if (!context) redirect("/login");
  const storeId = String(formData.get("storeId") ?? "");
  await selectActiveStore(context, storeId);
  redirect("/dashboard");
}

export async function resetPasswordWithTokenAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const token = String(formData.get("token") ?? "");
    const password = String(formData.get("password") ?? "");
    const confirm = String(formData.get("confirmPassword") ?? "");
    if (!token) return { ok: false, error: "This reset link is not valid." };
    if (password !== confirm) return { ok: false, error: "The passwords do not match." };
    const { consumePasswordResetToken } = await import("@/server/services/settings");
    await consumePasswordResetToken(token, password);
    redirect("/login?changed=1");
  } catch (error) {
    if ((error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return toActionError(error);
  }
}

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const context = await getAuthContext();
    if (!context) return { ok: false, error: "Your session has expired. Sign in again." };

    const currentPassword = String(formData.get("currentPassword") ?? "");
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    if (newPassword !== confirmPassword) return { ok: false, error: "The new passwords do not match." };
    const problems = passwordProblems(newPassword);
    if (problems.length > 0) return { ok: false, error: problems.join(" ") };

    const user = await db.user.findUnique({
      where: { id: context.user.id },
      select: { passwordHash: true },
    });
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return { ok: false, error: "Your current password is incorrect." };
    }

    const passwordHash = await hashPassword(newPassword);
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: context.user.id },
        data: { passwordHash, mustChangePassword: false },
      });
      await writeAudit(tx, {
        actorId: context.user.id,
        action: "auth.change_password",
        entityType: "User",
        entityId: context.user.id,
      });
    });
    await revokeAllSessionsForUser(context.user.id);
    await destroyCurrentSession();
    redirect("/login?changed=1");
  } catch (error) {
    if ((error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return toActionError(error);
  }
}
