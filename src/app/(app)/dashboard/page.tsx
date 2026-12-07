import Link from "next/link";
import { AlertTriangle, PackageOpen } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { getDashboard } from "@/server/services/dashboard";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, ORDER_STATUS_TONES } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/stat-card";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";
import { INTERNAL_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const context = await requireStoreContext();
  const params = await searchParams;
  const businessWide = params.scope === "business" && can(context, "reports.view");
  const data = await getDashboard({ storeId: context.activeStore.id, businessWide });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500">
            {businessWide ? "Business-wide view" : `${context.activeStore.name} · today in Dhaka time`}
          </p>
        </div>
        {can(context, "reports.view") ? (
          <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs">
            <Link
              href="/dashboard"
              className={`rounded-md px-2.5 py-1 font-medium ${businessWide ? "text-slate-600" : "bg-slate-900 text-white"}`}
            >
              This store
            </Link>
            <Link
              href="/dashboard?scope=business"
              className={`rounded-md px-2.5 py-1 font-medium ${businessWide ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              Business-wide
            </Link>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Orders today" value={data.counters.todayOrders} href="/orders" />
        <StatCard label="Pending" value={data.counters.pending} href="/orders?status=PENDING" tone="warning" />
        <StatCard
          label="Ready to dispatch"
          value={data.counters.readyToDispatch}
          href="/orders?status=READY_TO_DISPATCH"
          tone="warning"
        />
        <StatCard label="Dispatched" value={data.counters.dispatched} href="/orders?status=DISPATCHED" />
        <StatCard label="Delivered" value={data.counters.delivered} href="/orders?status=DELIVERED" tone="success" />
        <StatCard label="Returns" value={data.counters.returned} href="/orders/returns" tone="danger" />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Sales</CardTitle>
            <Badge tone="brand">BDT</Badge>
          </CardHeader>
          <CardBody className="space-y-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Today</p>
              <p className="text-2xl font-semibold tabular-nums text-slate-900">
                {formatMoney(data.sales.todayTotal)}
              </p>
              <p className="text-xs text-slate-500">{data.sales.todayCount} order(s)</p>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs uppercase tracking-wide text-slate-500">This month</p>
              <p className="text-xl font-semibold tabular-nums text-slate-900">
                {formatMoney(data.sales.monthTotal)}
              </p>
              <p className="text-xs text-slate-500">{data.sales.monthCount} order(s)</p>
            </div>
            <div className="space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <p className="flex items-center justify-between">
                <span>Unsettled parcels</span>
                <Link href="/payments/new" className="link">
                  {data.counters.unsettledCount}
                </Link>
              </p>
              <p className="flex items-center justify-between">
                <span>Open purchases</span>
                <Link href="/purchases" className="link">
                  {data.counters.openPurchases}
                </Link>
              </p>
              <p className="flex items-center justify-between">
                <span>Courier bookings (7d)</span>
                <span>{data.counters.courierActivity}</span>
              </p>
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Recent orders</CardTitle>
            <Link href="/orders" className="link text-xs">
              View all
            </Link>
          </CardHeader>
          {data.recentOrders.length === 0 ? (
            <EmptyState
              icon={PackageOpen}
              title="No orders yet"
              description="Create your first order to see it here."
              action={
                <Link href="/orders/new" className="link text-sm">
                  Create order
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th className="text-right">Total</th>
                    <th>Status</th>
                    <th className="hidden sm:table-cell">Courier</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td className="whitespace-nowrap">
                        <Link href={`/orders/${order.id}`} className="link">
                          {order.orderNumber}
                        </Link>
                        <p className="text-[11px] text-slate-400">{formatDateTime(order.placedAt)}</p>
                      </td>
                      <td className="max-w-[9rem] truncate">{order.customerName}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{formatMoney(order.totalAmount)}</td>
                      <td>
                        <Badge tone={ORDER_STATUS_TONES[order.status] ?? "neutral"}>
                          {INTERNAL_STATUS_LABELS[order.status] ?? order.status}
                        </Badge>
                      </td>
                      <td className="hidden text-xs text-slate-500 sm:table-cell">
                        {order.bookings[0]?.latestCourierStatus ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Low stock
            </CardTitle>
            <span className="text-xs text-slate-500">≤ {data.lowStockThreshold} available</span>
          </CardHeader>
          {data.lowStock.length === 0 ? (
            <EmptyState title="Everything is above the threshold" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.lowStock.map((row) => (
                <li key={row.variantId} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">{row.product}</span>
                    <span className="block text-[11px] text-slate-500">{row.sku}</span>
                  </span>
                  <Badge tone={row.available <= 0 ? "danger" : "warning"}>{row.available} available</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent payments</CardTitle>
            <Link href="/payments" className="link text-xs">
              All payments
            </Link>
          </CardHeader>
          {data.recentPayments.length === 0 ? (
            <EmptyState
              title="No payment IDs fetched yet"
              description="Add a courier payment ID to start settlement review."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recentPayments.map((payment) => (
                <li key={payment.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <Link href={`/payments/${payment.id}`} className="link truncate">
                    {payment.paymentId}
                  </Link>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-slate-600">{formatMoney(payment.total)}</span>
                    <Badge
                      tone={payment.status === "CONFIRMED" ? "success" : payment.status === "REVIEWED" ? "info" : "warning"}
                    >
                      {payment.status}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
