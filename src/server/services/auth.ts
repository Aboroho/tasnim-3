import "server-only";

import { db } from "@/server/db";
import { verifyPassword } from "@/server/auth/password";
import { createSession, clearActiveStoreCookie, setActiveStoreCookie } from "@/server/auth/session";
import { writeAudit } from "@/server/services/audit";
import type { AuthContext } from "@/server/auth/context";
import { ForbiddenError } from "@/server/errors";

const MAX_FAILED_ATTEMPTS = 8;
const LOCK_MINUTES = 15;

export type LoginResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string };

/**
 * Email + password login with per-account lockout. The generic error message
 * avoids revealing whether an email exists.
 */
export async function authenticate(input: {
  email: string;
  password: string;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      passwordHash: true,
      status: true,
      failedLoginCount: true,
      lockedUntil: true,
      mustChangePassword: true,
      defaultStoreId: true,
      stores: { select: { storeId: true, store: { select: { isActive: true } } } },
    },
  });

  const genericError = "Email or password is incorrect.";

  if (!user) {
    // Constant-ish work factor so missing accounts are not obviously faster.
    await verifyPassword(input.password, "scrypt$00$00");
    return { ok: false, error: genericError };
  }

  if (user.status !== "ACTIVE") {
    return { ok: false, error: "This account is inactive. Contact an administrator." };
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    return { ok: false, error: `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.` };
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    const failed = user.failedLoginCount + 1;
    await db.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failed,
        lockedUntil: failed >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    return { ok: false, error: genericError };
  }

  const activeStores = user.stores.filter((entry) => entry.store.isActive);

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await createSession({ userId: user.id, ip: input.ip ?? null, userAgent: input.userAgent ?? null });

  await writeAudit(db, {
    actorId: user.id,
    action: "auth.login",
    entityType: "User",
    entityId: user.id,
    ip: input.ip ?? null,
  });

  if (user.mustChangePassword) return { ok: true, redirectTo: "/change-password" };
  if (activeStores.length === 0) {
    return { ok: false, error: "You are not assigned to an active store. Contact an administrator." };
  }
  if (activeStores.length === 1) {
    await setActiveStoreCookie(activeStores[0]!.storeId);
  } else {
    await clearActiveStoreCookie();
  }

  return { ok: true, redirectTo: activeStores.length === 1 ? "/dashboard" : "/select-store" };
}

export async function selectActiveStore(context: AuthContext, storeId: string): Promise<void> {
  const allowed = context.stores.some((store) => store.id === storeId);
  if (!allowed) throw new ForbiddenError("You do not have access to that store.");
  await setActiveStoreCookie(storeId);
}
