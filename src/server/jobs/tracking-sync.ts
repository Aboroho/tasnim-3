import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { refreshTracking } from "@/server/services/courier";
import { getSettingNumber } from "@/server/services/dashboard";
import { SETTING_KEYS } from "@/lib/settings";
import { FINAL_COURIER_STATUSES } from "@/lib/constants";

const LOCK_NAME = "courier.tracking-sync";

/** Database-backed lock so overlapping cron invocations cannot double-work. */
export async function acquireJobLock(name: string, ttlSeconds: number): Promise<string | null> {
  const token = randomUUID();
  await db.$executeRaw`
    INSERT INTO \`JobLock\` (\`name\`, \`lockToken\`, \`lockedUntil\`, \`updatedAt\`)
    VALUES (${name}, ${token}, DATE_ADD(NOW(3), INTERVAL ${ttlSeconds} SECOND), NOW(3))
    ON DUPLICATE KEY UPDATE
      \`lockToken\` = IF(\`lockedUntil\` < NOW(3), ${token}, \`lockToken\`),
      \`lockedUntil\` = IF(\`lockedUntil\` < NOW(3), DATE_ADD(NOW(3), INTERVAL ${ttlSeconds} SECOND), \`lockedUntil\`),
      \`updatedAt\` = NOW(3)
  `;
  const rows = await db.$queryRaw<Array<{ lockToken: string }>>`
    SELECT \`lockToken\` FROM \`JobLock\` WHERE \`name\` = ${name}
  `;
  return rows[0]?.lockToken === token ? token : null;
}

export async function releaseJobLock(name: string, token: string): Promise<void> {
  await db.$executeRaw`
    UPDATE \`JobLock\` SET \`lockedUntil\` = NOW(3)
    WHERE \`name\` = ${name} AND \`lockToken\` = ${token}
  `;
}

export type SyncResult = {
  ran: boolean;
  checked: number;
  updated: number;
  errors: number;
  message: string;
};

/**
 * Cron-compatible tracking synchronisation. No Redis, no workers: a database
 * lock protects against overlap and each booking is updated idempotently.
 */
export async function runTrackingSync(options: { force?: boolean } = {}): Promise<SyncResult> {
  const intervalMinutes = await getSettingNumber(SETTING_KEYS.trackingSyncIntervalMinutes, 30);
  const batchSize = await getSettingNumber(SETTING_KEYS.trackingSyncBatchSize, 25);

  const token = await acquireJobLock(LOCK_NAME, 300);
  if (!token) {
    return { ran: false, checked: 0, updated: 0, errors: 0, message: "Another sync is already running." };
  }

  const run = await db.trackingSyncRun.create({ data: { status: "RUNNING" } });
  let checked = 0;
  let updated = 0;
  let errors = 0;

  try {
    const latestAllowedSync = new Date(Date.now() - intervalMinutes * 60_000);
    const bookings = await db.courierBooking.findMany({
      where: {
        status: "BOOKED",
        consignmentId: { not: null },
        OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: latestAllowedSync } }],
        NOT: { latestCourierStatus: { in: FINAL_COURIER_STATUSES } },
        order: { status: { in: ["READY_TO_DISPATCH", "DISPATCHED", "PARTIALLY_DELIVERED", "RETURN_IN_PROGRESS"] } },
      },
      orderBy: [{ lastSyncedAt: "asc" }],
      take: Math.min(Math.max(batchSize, 1), 100),
      select: { id: true },
    });

    for (const booking of bookings) {
      checked += 1;
      const result = await refreshTracking({ bookingId: booking.id, actorId: null, source: "SYNC" });
      if (result.error) errors += 1;
      else if (result.updated) updated += 1;
    }

    await db.trackingSyncRun.update({
      where: { id: run.id },
      data: {
        status: errors > 0 && checked === errors ? "FAILED" : "SUCCEEDED",
        finishedAt: new Date(),
        checkedCount: checked,
        updatedCount: updated,
        errorCount: errors,
        message: options.force ? "Forced run" : "Scheduled run",
      },
    });

    return {
      ran: true,
      checked,
      updated,
      errors,
      message: `Checked ${checked} booking(s); ${updated} status change(s).`,
    };
  } catch (error) {
    await db.trackingSyncRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        checkedCount: checked,
        updatedCount: updated,
        errorCount: errors,
        message: error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
      },
    });
    return {
      ran: false,
      checked,
      updated,
      errors,
      message: error instanceof Error ? error.message : "Synchronisation failed.",
    };
  } finally {
    await releaseJobLock(LOCK_NAME, token);
  }
}

export async function recentSyncRuns(limit = 5) {
  return db.trackingSyncRun.findMany({
    orderBy: { startedAt: "desc" },
    take: limit,
    select: {
      id: true,
      startedAt: true,
      finishedAt: true,
      status: true,
      checkedCount: true,
      updatedCount: true,
      errorCount: true,
      message: true,
    },
  });
}

export type SyncBooking = Prisma.CourierBookingGetPayload<{ select: { id: true } }>;
