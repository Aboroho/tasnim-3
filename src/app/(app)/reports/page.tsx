import Link from "next/link";
import { Download, FileSpreadsheet } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import {
  courierOutcomes,
  inventoryBalanceReport,
  ordersByStatus,
  purchaseReport,
  returnsSummary,
  salesByChannel,
  salesByDate,
  salesByStore,
  salesByVariant,
  settlementReport,
  unsettledOrders,
} from "@/server/services/reports";
import { listOrders } from "@/server/services/orders";
import { db } from "@/server/db";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { firstParam } from "@/lib/pagination";
import { endOfDhakaDay, formatDate, startOfDhakaDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  COURIER_STATUS_LABELS,
  INTERNAL_STATUS_LABELS,
  PURCHASE_STATUS_LABELS,
} from "@/lib/constants";

export const metadata = { title: "Reports" };

const TABS = [
  { key: "sales", label: "Sales" },
  { key: "orders", label: "Orders" },
  { key: "inventory", label: "Inventory" },
  { key: "courier", label: "Courier" },
  { key: "settlements", label: "Settlements" },
  { key: "purchases", label: "Purchases" },
  { key: "returns", label: "Returns" },
  { key: "customers", label: "Customers" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("reports.view");
  const params = await searchParams;
  const tab = (firstParam(params.report) ?? "sales") as TabKey;
  const scope =
    firstParam(params.scope) === "business" && can(context, "reports.view") ? "business" : "store";
  const storeId = scope === "business" ? undefined : context.activeStore.id;
  const fromParam = firstParam(params.from);
  const toParam = firstParam(params.to);
  const from = startOfDhakaDay(fromParam) ?? new Date(Date.now() - 29 * 86400000);
  const to = endOfDhakaDay(toParam) ?? new Date();
  const range = { from, to };

  const exportQuery = new URLSearchParams({
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    scope,
  });
  const exportHref = (report: string, format: "csv" | "xlsx") => {
    const search = new URLSearchParams(exportQuery);
    search.set("report", report);
    search.set("format", format);
    return `/api/reports/export?${search.toString()}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Reports</h1>
          <p className="text-sm text-slate-500">
            Operational reporting for{" "}
            {scope === "business" ? "both stores" : context.activeStore.name} · {formatDate(from)} –{" "}
            {formatDate(to)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can(context, "reports.view") ? (
            <Link
              href={`/reports?report=${tab}&scope=${scope === "business" ? "store" : "business"}&from=${from.toISOString().slice(0, 10)}&to=${to.toISOString().slice(0, 10)}`}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {scope === "business" ? "This store" : "Both stores"}
            </Link>
          ) : null}
          <form method="get" action="/reports" className="flex flex-wrap items-end gap-1.5">
            <input type="hidden" name="report" value={tab} />
            <input type="hidden" name="scope" value={scope} />
            <label>
              <span className="field-label">From</span>
              <input
                type="date"
                name="from"
                defaultValue={from.toISOString().slice(0, 10)}
                className="input input-sm"
              />
            </label>
            <label>
              <span className="field-label">To</span>
              <input
                type="date"
                name="to"
                defaultValue={to.toISOString().slice(0, 10)}
                className="input input-sm"
              />
            </label>
            <button
              type="submit"
              className="h-8 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white"
            >
              Apply
            </button>
          </form>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((entry) => (
          <Link
            key={entry.key}
            href={`/reports?report=${entry.key}&scope=${scope}&from=${from.toISOString().slice(0, 10)}&to=${to.toISOString().slice(0, 10)}`}
            className={
              tab === entry.key
                ? "rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                : "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
            }
          >
            {entry.label}
          </Link>
        ))}
      </div>

      {tab === "sales" ? (
        <SalesTab range={range} storeId={storeId} exportHref={exportHref} />
      ) : null}
      {tab === "orders" ? (
        <OrdersTab range={range} storeId={storeId} exportHref={exportHref} />
      ) : null}
      {tab === "inventory" ? (
        <InventoryTab storeId={storeId} exportHref={exportHref} scope={scope} />
      ) : null}
      {tab === "courier" ? <CourierTab storeId={storeId} exportHref={exportHref} /> : null}
      {tab === "settlements" ? <SettlementsTab range={range} exportHref={exportHref} /> : null}
      {tab === "purchases" ? <PurchasesTab range={range} exportHref={exportHref} /> : null}
      {tab === "returns" ? <ReturnsTab range={range} exportHref={exportHref} /> : null}
      {tab === "customers" ? <CustomersTab exportHref={exportHref} /> : null}
    </div>
  );
}

type ExportFn = (report: string, format: "csv" | "xlsx") => string;

function ExportLinks({ href, report }: { href: ExportFn; report: string }) {
  return (
    <div className="flex gap-1.5">
      <a
        href={href(report, "csv")}
        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
      >
        <Download className="h-3 w-3" /> CSV
      </a>
      <a
        href={href(report, "xlsx")}
        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
      >
        <FileSpreadsheet className="h-3 w-3" /> Excel
      </a>
    </div>
  );
}

async function SalesTab({
  range,
  storeId,
  exportHref,
}: {
  range: { from: Date; to: Date };
  storeId?: string;
  exportHref: ExportFn;
}) {
  const [byDate, byVariant, byChannel, byStore] = await Promise.all([
    salesByDate(range, storeId),
    salesByVariant(range, storeId, 20),
    salesByChannel(range, storeId),
    salesByStore(range),
  ]);
  const gross = byDate.reduce((sum, row) => sum + Number(row.gross.toString()), 0);
  const orders = byDate.reduce((sum, row) => sum + row.orders, 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Orders" value={orders} />
        <StatCard label="Gross sales" value={formatMoney(gross)} />
        <StatCard label="Days with sales" value={byDate.length} />
        <StatCard label="Top variant units" value={byVariant[0]?.quantity ?? 0} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Sales by day</CardTitle>
            <ExportLinks href={exportHref} report="sales-by-date" />
          </CardHeader>
          <Table
            headers={["Day", "Orders", "Gross", "Discounts"]}
            rows={byDate.map((row) => [
              row.day,
              row.orders,
              formatMoney(row.gross),
              formatMoney(row.discounts),
            ])}
            align={["left", "right", "right", "right"]}
          />
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales by channel</CardTitle>
            <ExportLinks href={exportHref} report="sales-by-channel" />
          </CardHeader>
          <Table
            headers={["Channel", "Orders", "Total"]}
            rows={byChannel.map((row) => [row.channel, row.orders, formatMoney(row.total)])}
            align={["left", "right", "right"]}
          />
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top variants</CardTitle>
            <ExportLinks href={exportHref} report="sales-by-variant" />
          </CardHeader>
          <Table
            headers={["SKU", "Product", "Units", "Gross"]}
            rows={byVariant.map((row) => [
              row.sku,
              `${row.product}${row.variant ? ` · ${row.variant}` : ""}`,
              row.quantity,
              formatMoney(row.gross),
            ])}
            align={["left", "left", "right", "right"]}
          />
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales by store</CardTitle>
            <ExportLinks href={exportHref} report="sales-by-store" />
          </CardHeader>
          <Table
            headers={["Store", "Orders", "Total"]}
            rows={byStore.map((row) => [row.storeName, row.orders, formatMoney(row.total)])}
            align={["left", "right", "right"]}
          />
        </Card>
      </div>
    </div>
  );
}

async function OrdersTab({
  range,
  storeId,
  exportHref,
}: {
  range: { from: Date; to: Date };
  storeId?: string;
  exportHref: ExportFn;
}) {
  const [{ rows }, statuses] = await Promise.all([
    listOrders({ storeId, from: range.from, to: range.to, page: 1, pageSize: 20, sort: "newest" }),
    ordersByStatus(storeId),
  ]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {statuses.slice(0, 4).map((row) => (
          <StatCard
            key={row.status}
            label={INTERNAL_STATUS_LABELS[row.status] ?? row.status}
            value={row.count}
          />
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Orders in range</CardTitle>
          <ExportLinks href={exportHref} report="orders" />
        </CardHeader>
        <Table
          headers={["Order", "Customer", "Store", "Status", "Total", "COD"]}
          rows={rows.map((row) => [
            row.orderNumber,
            row.customerName,
            row.store.name,
            INTERNAL_STATUS_LABELS[row.status] ?? row.status,
            formatMoney(row.totalAmount),
            formatMoney(row.codAmount),
          ])}
          align={["left", "left", "left", "left", "right", "right"]}
        />
        <p className="px-3 py-2 text-[11px] text-slate-500">
          The screen shows the 20 newest; exports include every order in the selected range (up to
          5,000 rows).
        </p>
      </Card>
    </div>
  );
}

async function InventoryTab({
  storeId,
  exportHref,
  scope,
}: {
  storeId?: string;
  exportHref: ExportFn;
  scope: string;
}) {
  const { rows, total } = await inventoryBalanceReport({
    storeId,
    page: 1,
    pageSize: 20,
    lowOnly: false,
  });
  const value = rows.reduce(
    (sum, row) =>
      sum +
      (row.onHand -
        row.courierCustody -
        row.transferInTransit -
        row.returnInProgress -
        row.damaged) *
        Number(row.variant.avgCost.toString()),
    0,
  );
  const inventoryGroups = Array.from(
    rows.reduce((groups, row) => {
      const key = `${row.variant.product.name}::${row.store.name}`;
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
      return groups;
    }, new Map<string, typeof rows>()),
  );
  const inventoryTableRows = inventoryGroups.flatMap(([key, variants]) => {
    const totals = variants.reduce(
      (sum, row) => ({
        onHand: sum.onHand + row.onHand,
        reserved: sum.reserved + row.reserved,
        custody: sum.custody + row.courierCustody,
        transit: sum.transit + row.transferInTransit,
        damaged: sum.damaged + row.damaged,
      }),
      { onHand: 0, reserved: 0, custody: 0, transit: 0, damaged: 0 },
    );
    const [productName, storeName] = key.split("::");
    return [
      [
        "",
        `${productName}${storeId ? "" : ` · ${storeName}`}`,
        totals.onHand,
        totals.reserved,
        totals.custody,
        totals.transit,
        totals.damaged,
      ] as (string | number)[],
      ...variants.map(
        (row) =>
          [
            row.variant.sku,
            `↳ ${row.variant.attributesText ?? "Standard variant"}`,
            row.onHand,
            row.reserved,
            row.courierCustody,
            row.transferInTransit,
            row.damaged,
          ] as (string | number)[],
      ),
    ];
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Tracked variants" value={total} />
        <StatCard label="Stock value (page)" value={formatMoney(value)} />
        <StatCard label="Scope" value={scope === "business" ? "Both stores" : "This store"} />
        <StatCard label="On hand (page)" value={rows.reduce((sum, row) => sum + row.onHand, 0)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Inventory balance</CardTitle>
          <ExportLinks href={exportHref} report="inventory" />
        </CardHeader>
        <Table
          headers={["SKU", "Product", "On hand", "Reserved", "Custody", "Transit", "Damaged"]}
          rows={inventoryTableRows}
          align={["left", "left", "right", "right", "right", "right", "right"]}
        />
        <p className="px-3 py-2 text-[11px] text-slate-500">
          Available = on hand − reserved − courier custody − in transit − returns awaiting receipt −
          damaged.
        </p>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Inventory movements</CardTitle>
          <ExportLinks href={exportHref} report="movements" />
        </CardHeader>
        <p className="px-3 pb-3 text-xs text-slate-500">
          Full movement log with running balances is exported for the selected range.
        </p>
      </Card>
    </div>
  );
}

async function CourierTab({ storeId, exportHref }: { storeId?: string; exportHref: ExportFn }) {
  const [outcomes, unsettled] = await Promise.all([
    courierOutcomes(),
    unsettledOrders(storeId, 25),
  ]);

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <CardTitle>Courier outcomes</CardTitle>
          <ExportLinks href={exportHref} report="courier" />
        </CardHeader>
        <Table
          headers={["Status", "Bookings"]}
          rows={outcomes.map((row) => [COURIER_STATUS_LABELS[row.status] ?? row.status, row.count])}
          align={["left", "right"]}
        />
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Unsettled delivered orders</CardTitle>
          <ExportLinks href={exportHref} report="orders" />
        </CardHeader>
        <Table
          headers={["Order", "Customer", "Courier status", "Total"]}
          rows={unsettled.map((row) => [
            row.orderNumber,
            row.customerName,
            row.bookings[0]?.latestCourierStatus ?? "not booked",
            formatMoney(row.totalAmount),
          ])}
          align={["left", "left", "left", "right"]}
        />
      </Card>
    </div>
  );
}

async function SettlementsTab({
  range,
  exportHref,
}: {
  range: { from: Date; to: Date };
  exportHref: ExportFn;
}) {
  const report = await settlementReport(range);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Allocations" value={report.totals._count._all} />
        <StatCard label="Collected" value={formatMoney(report.totals._sum.collectedAmount)} />
        <StatCard label="Courier charges" value={formatMoney(report.totals._sum.courierCharge)} />
        <StatCard label="Net payable" value={formatMoney(report.totals._sum.netPayable)} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Settlement allocations</CardTitle>
          <ExportLinks href={exportHref} report="settlements" />
        </CardHeader>
        <Table
          headers={["Batch", "Order", "Collected", "Courier", "Return", "Net payable"]}
          rows={report.allocations.map((row) => [
            row.paymentBatchRef,
            row.order.orderNumber,
            formatMoney(row.collectedAmount),
            formatMoney(row.courierCharge),
            formatMoney(row.returnCharge),
            formatMoney(row.netPayable),
          ])}
          align={["left", "left", "right", "right", "right", "right"]}
        />
      </Card>
    </div>
  );
}

async function PurchasesTab({
  range,
  exportHref,
}: {
  range: { from: Date; to: Date };
  exportHref: ExportFn;
}) {
  const report = await purchaseReport(range);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatCard label="Purchase orders" value={report.count} />
        <StatCard label="Landed cost" value={formatMoney(report.total)} />
        <StatCard label="Shown" value={report.rows.length} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Purchases in range</CardTitle>
          <ExportLinks href={exportHref} report="purchases" />
        </CardHeader>
        <Table
          headers={["PO", "Supplier", "Store", "Status", "Landed cost"]}
          rows={report.rows.map((row) => [
            row.purchaseNumber,
            row.supplier.name,
            row.store.name,
            PURCHASE_STATUS_LABELS[row.status] ?? row.status,
            formatMoney(row.landedCostTotal),
          ])}
          align={["left", "left", "left", "left", "right"]}
        />
      </Card>
    </div>
  );
}

async function ReturnsTab({
  range,
  exportHref,
}: {
  range: { from: Date; to: Date };
  exportHref: ExportFn;
}) {
  const summary = await returnsSummary(range);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Return lines" value={summary.lines} />
        <StatCard label="Units returned" value={summary.quantity} />
        <StatCard label="Accepted" value={summary.accepted} />
        <StatCard label="Rejected" value={summary.rejected} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Return register</CardTitle>
          <ExportLinks href={exportHref} report="returns" />
        </CardHeader>
        <p className="px-3 pb-3 text-xs text-slate-500">
          The export lists every return with units, accepted and rejected quantities. Returns are
          inspected before stock becomes sellable again.
        </p>
      </Card>
    </div>
  );
}

async function CustomersTab({ exportHref }: { exportHref: ExportFn }) {
  const [total, recent] = await Promise.all([
    db.customer.count(),
    db.customer.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        name: true,
        primaryPhone: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
    }),
  ]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatCard label="Customers" value={total} />
        <StatCard label="Newest shown" value={recent.length} />
        <StatCard label="Scope" value="Business-wide" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Customer book</CardTitle>
          <ExportLinks href={exportHref} report="customers" />
        </CardHeader>
        <Table
          headers={["Name", "Phone", "Orders", "Since"]}
          rows={recent.map((row) => [
            row.name,
            row.primaryPhone,
            row._count.orders,
            formatDate(row.createdAt),
          ])}
          align={["left", "left", "right", "left"]}
        />
      </Card>
    </div>
  );
}

function Table({
  headers,
  rows,
  align,
}: {
  headers: string[];
  rows: (string | number)[][];
  align: ("left" | "right")[];
}) {
  if (rows.length === 0) {
    return <p className="px-3 py-6 text-center text-xs text-slate-500">No data for this range.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            {headers.map((header, index) => (
              <th key={header} className={align[index] === "right" ? "text-right" : undefined}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={
                    align[cellIndex] === "right"
                      ? "text-right tabular-nums"
                      : "max-w-[16rem] truncate"
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
