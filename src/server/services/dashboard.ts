import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { startOfDhakaToday } from "@/lib/dates";
import { SETTING_DEFAULTS, SETTING_KEYS } from "@/lib/settings";

export async function getSetting(key: string): Promise<string> {
  const row = await db.systemSetting.findUnique({ where: { key }, select: { value: true } });
  return row?.value ?? SETTING_DEFAULTS[key] ?? "";
}

export async function getSettingNumber(key: string, fallback: number): Promise<number> {
  const raw = await getSetting(key);
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export async function setSetting(key: string, value: string, actorId: string): Promise<void> {
  await db.systemSetting.upsert({
    where: { key },
    create: { key, value, updatedById: actorId },
    update: { value, updatedById: actorId },
  });
}

export async function allSettings() {
  const rows = await db.systemSetting.findMany({ orderBy: { key: "asc" } });
  const map = new Map(rows.map((row) => [row.key, row.value]));
  return Object.entries(SETTING_DEFAULTS).map(([key, fallback]) => ({
    key,
    value: map.get(key) ?? fallback,
    stored: map.has(key),
  }));
}

export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;

export async function getDashboard(input: { storeId?: string; businessWide?: boolean }) {
  const today = startOfDhakaToday();
  const monthStart = new Date(today);
  monthStart.setUTCDate(1);
  const storeFilter = input.businessWide || !input.storeId ? {} : { storeId: input.storeId };
  const lowStockThreshold = await getSettingNumber(SETTING_KEYS.lowStockThreshold, 5);

  const [
    todayOrders,
    pending,
    readyToDispatch,
    dispatched,
    delivered,
    returned,
    todaySales,
    monthSales,
    unsettledCount,
    recentPayments,
    lowStock,
    openPurchases,
    courierActivity,
  ] = await Promise.all([
    db.order.count({ where: { ...storeFilter, placedAt: { gte: today } } }),
    db.order.count({ where: { ...storeFilter, status: "PENDING" } }),
    db.order.count({ where: { ...storeFilter, status: "READY_TO_DISPATCH" } }),
    db.order.count({ where: { ...storeFilter, status: "DISPATCHED" } }),
    db.order.count({ where: { ...storeFilter, status: "DELIVERED" } }),
    db.order.count({ where: { ...storeFilter, status: { in: ["RETURNED", "PARTIALLY_RETURNED", "RETURN_IN_PROGRESS"] } } }),
    db.order.aggregate({
      where: { ...storeFilter, placedAt: { gte: today }, status: { not: "CANCELLED" } },
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    db.order.aggregate({
      where: { ...storeFilter, placedAt: { gte: monthStart }, status: { not: "CANCELLED" } },
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    db.order.count({
      where: {
        ...storeFilter,
        bookingStatus: "BOOKED",
        settlementStatus: { not: "CONFIRMED" },
        status: { in: ["DISPATCHED", "PARTIALLY_DELIVERED", "DELIVERED", "RETURN_IN_PROGRESS", "PARTIALLY_RETURNED", "RETURNED"] },
      },
    }),
    db.payment.findMany({
      orderBy: { fetchedAt: "desc" },
      take: 5,
      select: { id: true, paymentId: true, total: true, status: true, fetchedAt: true },
    }),
    db.$queryRaw<Array<{ variantId: string; sku: string; product: string; available: number; onHand: number }>>`
      SELECT b.\`variantId\` AS variantId,
             v.\`sku\` AS sku,
             p.\`name\` AS product,
             (b.\`onHand\` - b.\`reserved\`) AS available,
             b.\`onHand\` AS onHand
      FROM \`InventoryBalance\` b
      JOIN \`ProductVariant\` v ON v.\`id\` = b.\`variantId\`
      JOIN \`Product\` p ON p.\`id\` = v.\`productId\`
      WHERE (b.\`onHand\` - b.\`reserved\`) <= ${lowStockThreshold}
        ${input.businessWide || !input.storeId ? Prisma.empty : Prisma.sql`AND b.\`storeId\` = ${input.storeId}`}
      ORDER BY available ASC, v.\`sku\` ASC
      LIMIT 8
    `,
    db.purchase.count({
      where: { ...storeFilter, status: { in: ["CONFIRMED", "PARTIALLY_RECEIVED"] } },
    }),
    db.courierBooking.count({
      where: {
        bookedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        ...(input.businessWide || !input.storeId ? {} : { order: { storeId: input.storeId } }),
      },
    }),
  ]);

  const recentOrders = await db.order.findMany({
    where: { ...storeFilter },
    orderBy: { placedAt: "desc" },
    take: 8,
    select: {
      id: true,
      orderNumber: true,
      customerName: true,
      totalAmount: true,
      status: true,
      placedAt: true,
      bookings: { select: { latestCourierStatus: true }, take: 1 },
    },
  });

  return {
    today,
    counters: {
      todayOrders,
      pending,
      readyToDispatch,
      dispatched,
      delivered,
      returned,
      openPurchases,
      courierActivity,
      unsettledCount,
    },
    sales: {
      todayTotal: todaySales._sum.totalAmount ?? new Prisma.Decimal(0),
      todayCount: todaySales._count._all,
      monthTotal: monthSales._sum.totalAmount ?? new Prisma.Decimal(0),
      monthCount: monthSales._count._all,
    },
    lowStock,
    recentPayments,
    recentOrders,
    lowStockThreshold,
  };
}
