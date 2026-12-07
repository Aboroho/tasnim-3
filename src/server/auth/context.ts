import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { hasPermission } from "@/lib/permissions";
import { hashSessionToken, readActiveStoreCookie, readSessionToken } from "@/server/auth/session";

export type ActiveStore = { id: string; code: string; name: string };

export type AuthContext = {
  user: {
    id: string;
    name: string;
    email: string;
    mustChangePassword: boolean;
  };
  roles: string[];
  permissions: string[];
  stores: ActiveStore[];
  activeStore: ActiveStore | null;
};

/** Loaded once per request; every server component/action reuses this. */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const token = await readSessionToken();
  if (!token) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          mustChangePassword: true,
          stores: { select: { store: { select: { id: true, code: true, name: true, isActive: true } } } },
          roles: { select: { role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } } } },
        },
      },
    },
  });

  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  if (session.user.status !== "ACTIVE") return null;

  // Touch the session at most once per hour to keep write traffic low.
  if (Date.now() - session.lastUsedAt.getTime() > 60 * 60 * 1000) {
    await db.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } });
  }

  const stores = session.user.stores
    .map((entry) => entry.store)
    .filter((store) => store.isActive)
    .map((store) => ({ id: store.id, code: store.code, name: store.name }));

  const permissions = Array.from(
    new Set(session.user.roles.flatMap((entry) => entry.role.permissions.map((rp) => rp.permission.key))),
  ).sort();

  const cookieStoreId = await readActiveStoreCookie();
  const activeStore =
    (cookieStoreId ? stores.find((store) => store.id === cookieStoreId) : undefined) ??
    (stores.length === 1 ? stores[0]! : null);

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      mustChangePassword: session.user.mustChangePassword,
    },
    roles: session.user.roles.map((entry) => entry.role.name),
    permissions,
    stores,
    activeStore,
  };
});

/** For pages: redirects to login when there is no session. */
export async function requireAuth(): Promise<AuthContext> {
  const context = await getAuthContext();
  if (!context) redirect("/login");
  return context;
}

/** For pages: requires a permission, otherwise 403. */
export async function requirePermission(permission: string): Promise<AuthContext> {
  const context = await requireAuth();
  if (!can(context, permission)) {
    throw new ForbiddenError();
  }
  return context;
}

/** For pages that operate inside one store. */
export async function requireStoreContext(
  permission?: string,
): Promise<AuthContext & { activeStore: ActiveStore }> {
  const context = permission ? await requirePermission(permission) : await requireAuth();
  if (!context.activeStore) redirect("/select-store");
  return { ...context, activeStore: context.activeStore };
}

/** For server actions/services: throws instead of redirecting. */
export async function assertPermission(permission: string): Promise<AuthContext> {
  const context = await getAuthContext();
  if (!context) throw new ForbiddenError("Your session has expired. Please sign in again.");
  if (!can(context, permission)) throw new ForbiddenError();
  return context;
}

export async function assertStoreAccess(storeId: string): Promise<AuthContext> {
  const context = await requireAuth();
  if (!context.stores.some((store) => store.id === storeId)) {
    throw new ForbiddenError("You do not have access to that store.");
  }
  return context;
}

export function can(context: AuthContext, permission: string): boolean {
  return hasPermission(context.permissions, permission);
}
