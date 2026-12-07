import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/server/db";

export const SESSION_COOKIE = "tasnim_session";
export const ACTIVE_STORE_COOKIE = "tasnim_store";

const DEFAULT_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS ?? 30);

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function createSession(input: {
  userId: string;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const ttlDays = Number.isFinite(DEFAULT_TTL_DAYS) && DEFAULT_TTL_DAYS > 0 ? DEFAULT_TTL_DAYS : 30;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.session.create({
    data: {
      userId: input.userId,
      tokenHash: hashSessionToken(token),
      ip: input.ip ?? null,
      userAgent: input.userAgent?.slice(0, 255) ?? null,
      expiresAt,
    },
  });

  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions(ttlDays * 24 * 60 * 60));
}

export async function readSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function destroyCurrentSession(): Promise<void> {
  const token = await readSessionToken();
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(ACTIVE_STORE_COOKIE);
  if (!token) return;
  await db.session.updateMany({
    where: { tokenHash: hashSessionToken(token) },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await db.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function setActiveStoreCookie(storeId: string): Promise<void> {
  const store = await cookies();
  store.set(ACTIVE_STORE_COOKIE, storeId, cookieOptions(60 * 60 * 24 * 365));
}

export async function readActiveStoreCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACTIVE_STORE_COOKIE)?.value ?? null;
}

export async function clearActiveStoreCookie(): Promise<void> {
  const store = await cookies();
  store.delete(ACTIVE_STORE_COOKIE);
}
