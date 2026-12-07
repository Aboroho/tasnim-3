import "server-only";

import { db } from "@/server/db";
import { listOrders } from "@/server/services/orders";
import { listReturns } from "@/server/services/returns";
import {
  courierOutcomes,
  inventoryBalanceReport,
  inventoryMovementsReport,
  purchaseReport,
  salesByChannel,
  salesByDate,
  salesByStore,
  salesByVariant,
  ordersByStatus,
  settlementReport,
  type ReportRange,
} from "@/server/services/reports";

export type ReportKey =
  | "orders"
  | "sales-by-date"
  | "sales-by-variant"
  | "sales-by-channel"
  | "sales-by-store"
  | "inventory"
  | "movements"
  | "purchases"
  | "settlements"
  | "returns"
  | "courier";

export type ReportDataset = {
  title: string;
  headers: string[];
  rows: (string | number | null)[][];
  totals?: Record<string, string | number>;
};

const money = (value: { toString(): string } | null | undefined) => (value ? value.toString() : "0.00");

export async function buildReport(
  key: ReportKey,
  params: { storeId: string | null; range: ReportRange; search?: string },
): Promise<ReportDataset> {
  switch (key) {
    case "orders": {
      const { rows } = await listOrders({
        storeId: params.storeId ?? undefined,
        from: params.range.from,
        to: params.range.to,
        page: 1,
        pageSize: 5000,
      });
      return {
        title: "Orders",
        headers: [
          "Order",
          "Placed at",
          "Customer",
          "Phone",
          "Store",
          "Channel",
          "Status",
          "Courier status",
          "Tracking code",
          "Total",
          "COD",
          "Settlement status",
          "Settlement net",
        ],
        rows: rows.map((row) => [
          row.orderNumber,
          row.placedAt.toISOString(),
          row.customerName,
          row.customerPhone,
          row.store.name,
          row.channel.name,
          row.status,
          row.bookings[0]?.latestCourierStatus ?? "",
          row.courierTrackingCode ?? "",
          money(row.totalAmount),
          money(row.codAmount),
          row.settlementStatus,
          money(row.settlementNetPayable),
        ]),
      };
    }

    case "sales-by-date": {
      const rows = await salesByDate(params.range, params.storeId ?? undefined);
      return {
        title: "Sales by day",
        headers: ["Day (Dhaka)", "Orders", "Gross", "Discounts"],
        rows: rows.map((row) => [row.day, row.orders, money(row.gross), money(row.discounts)]),
      };
    }

    case "sales-by-variant": {
      const rows = await salesByVariant(params.range, params.storeId ?? undefined, 1000);
      return {
        title: "Sales by variant",
        headers: ["SKU", "Product", "Variant", "Units", "Gross", "Cost", "Margin"],
        rows: rows.map((row) => [
          row.sku,
          row.product,
          row.variant,
          row.quantity,
          money(row.gross),
          money(row.cost),
          money({ toString: () => (Number(row.gross) - Number(row.cost)).toFixed(2) }),
        ]),
      };
    }

    case "sales-by-channel": {
      const rows = await salesByChannel(params.range, params.storeId ?? undefined);
      return {
        title: "Sales by channel",
        headers: ["Channel", "Orders", "Total"],
        rows: rows.map((row) => [row.channel, row.orders, money(row.total)]),
      };
    }

    case "sales-by-store": {
      const rows = await salesByStore(params.range);
      return {
        title: "Sales by store",
        headers: ["Store", "Orders", "Total"],
        rows: rows.map((row) => [row.storeName, row.orders, money(row.total)]),
      };
    }

    case "inventory": {
      const { rows } = await inventoryBalanceReport({
        storeId: params.storeId ?? undefined,
        search: params.search,
        page: 1,
        pageSize: 5000,
      });
      return {
        title: "Inventory balance",
        headers: [
          "Store",
          "SKU",
          "Product",
          "Variant",
          "On hand",
          "Reserved",
          "Available",
          "Courier custody",
          "In transit",
          "Returns awaiting",
          "Damaged",
          "Avg cost",
        ],
        rows: rows.map((row) => {
          const available =
            row.onHand - row.reserved - row.courierCustody - row.transferInTransit - row.returnInProgress - row.damaged;
          return [
            row.store.name,
            row.variant.sku,
            row.variant.product.name,
            row.variant.attributesText ?? "",
            row.onHand,
            row.reserved,
            available,
            row.courierCustody,
            row.transferInTransit,
            row.returnInProgress,
            row.damaged,
            money(row.variant.avgCost),
          ];
        }),
      };
    }

    case "movements": {
      const { rows } = await inventoryMovementsReport({
        storeId: params.storeId ?? undefined,
        from: params.range.from,
        to: params.range.to,
        page: 1,
        pageSize: 5000,
      });
      return {
        title: "Inventory movements",
        headers: ["When", "Store", "SKU", "Product", "Type", "Quantity", "On hand after", "Reserved after", "Reference", "Note"],
        rows: rows.map((row) => [
          row.createdAt.toISOString(),
          row.store.name,
          row.variant.sku,
          row.variant.product.name,
          row.type,
          row.quantity,
          row.onHandAfter,
          row.reservedAfter,
          row.referenceType ? `${row.referenceType}:${row.referenceId ?? ""}` : "",
          row.note ?? "",
        ]),
      };
    }

    case "purchases": {
      const report = await purchaseReport(params.range);
      return {
        title: "Purchases",
        headers: ["PO", "Date", "Supplier", "Store", "Status", "Landed cost"],
        rows: report.rows.map((row) => [
          row.purchaseNumber,
          row.purchaseDate.toISOString().slice(0, 10),
          row.supplier.name,
          row.store.name,
          row.status,
          money(row.landedCostTotal),
        ]),
        totals: { "Landed cost total": money(report.total), Count: report.count },
      };
    }

    case "settlements": {
      const report = await settlementReport(params.range);
      return {
        title: "Courier settlements",
        headers: [
          "Batch",
          "Order",
          "Customer",
          "Collected",
          "Courier charge",
          "Return charge",
          "Other deduction",
          "Net payable",
          "Confirmed at",
        ],
        rows: report.allocations.map((row) => [
          row.paymentBatchRef,
          row.order.orderNumber,
          row.order.customerName,
          money(row.collectedAmount),
          money(row.courierCharge),
          money(row.returnCharge),
          money(row.otherDeduction),
          money(row.netPayable),
          row.confirmedAt.toISOString(),
        ]),
        totals: {
          "Net payable total": money(report.totals._sum.netPayable),
          Allocations: report.totals._count._all,
        },
      };
    }

    case "returns": {
      const { rows } = await listReturns({
        storeId: params.storeId ?? undefined,
        page: 1,
        pageSize: 5000,
      });
      return {
        title: "Returns",
        headers: ["Return", "Order", "Customer", "Status", "Requested", "Units", "Accepted", "Rejected"],
        rows: rows.map((row) => [
          row.returnNumber,
          row.order.orderNumber,
          row.order.customerName,
          row.status,
          row.requestedAt.toISOString(),
          row.items.reduce((sum, item) => sum + item.quantity, 0),
          row.items.reduce((sum, item) => sum + item.acceptedQty, 0),
          row.items.reduce((sum, item) => sum + item.rejectedQty, 0),
        ]),
      };
    }

    case "courier": {
      const [outcomes, statuses] = await Promise.all([
        courierOutcomes(),
        ordersByStatus(params.storeId ?? undefined),
      ]);
      return {
        title: "Courier outcomes",
        headers: ["Courier status", "Bookings"],
        rows: [
          ...outcomes.map((row) => [row.status, row.count] as (string | number)[]),
          ...statuses.map((row) => [`order:${row.status}`, row.count] as (string | number)[]),
        ],
      };
    }

    default:
      throw new Error(`Unknown report: ${String(key)}`);
  }
}

export async function customerExportRows(search?: string) {
  const customers = await db.customer.findMany({
    where: search
      ? { OR: [{ name: { contains: search } }, { primaryPhone: { contains: search } }] }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 5000,
    select: {
      name: true,
      primaryPhone: true,
      altPhone: true,
      createdAt: true,
      addresses: { take: 1, select: { area: true, city: true, address: true } },
      _count: { select: { orders: true } },
    },
  });
  return {
    title: "Customers",
    headers: ["Name", "Phone", "Alt phone", "Area", "City", "Address", "Orders", "Since"],
    rows: customers.map((customer) => [
      customer.name,
      customer.primaryPhone,
      customer.altPhone ?? "",
      customer.addresses[0]?.area ?? "",
      customer.addresses[0]?.city ?? "",
      customer.addresses[0]?.address ?? "",
      customer._count.orders,
      customer.createdAt.toISOString().slice(0, 10),
    ]),
  } satisfies ReportDataset;
}
