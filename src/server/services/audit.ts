import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { DbClient } from "@/server/db";

function serialize(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, raw) => {
      if (typeof raw === "bigint") return raw.toString();
      if (raw && typeof raw === "object" && "toString" in raw && raw.constructor?.name === "Decimal") {
        return raw.toString();
      }
      return raw;
    }),
  ) as Prisma.InputJsonValue;
}

export async function writeAudit(
  tx: DbClient,
  input: {
    actorId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    storeId?: string | null;
    before?: unknown;
    after?: unknown;
    metadata?: unknown;
    ip?: string | null;
  },
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      storeId: input.storeId ?? null,
      before: serialize(input.before),
      after: serialize(input.after),
      metadata: serialize(input.metadata),
      ip: input.ip ?? null,
    },
  });
}

export async function listAuditLog(input: {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  page: number;
  pageSize: number;
}) {
  const where: Prisma.AuditLogWhereInput = {
    ...(input.entityType ? { entityType: input.entityType } : {}),
    ...(input.entityId ? { entityId: input.entityId } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
  };
  const { db } = await import("@/server/db");
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        createdAt: true,
        before: true,
        after: true,
        metadata: true,
        actor: { select: { name: true, email: true } },
      },
    }),
  ]);
  return { rows, total };
}
