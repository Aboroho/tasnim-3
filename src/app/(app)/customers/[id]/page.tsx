import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { db } from "@/server/db";
import { ActionForm } from "@/components/forms/action-form";
import { saveCustomerAction } from "@/server/actions/customers";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, ORDER_STATUS_TONES } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { INTERNAL_STATUS_LABELS, RETURN_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Customer" };

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("customers.view");

  const customer = await db.customer.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      primaryPhone: true,
      altPhone: true,
      email: true,
      notes: true,
      isBlocked: true,
      createdAt: true,
      addresses: { orderBy: [{ isDefault: "desc" }], select: { id: true, address: true, area: true, city: true, isDefault: true } },
      orders: {
        orderBy: { placedAt: "desc" },
        take: 25,
        select: {
          id: true,
          orderNumber: true,
          placedAt: true,
          status: true,
          totalAmount: true,
          codAmount: true,
          store: { select: { id: true, name: true } },
          _count: { select: { returns: true } },
        },
      },
    },
  });
  if (!customer) notFound();

  const storeOrders = customer.orders.filter((order) => order.store.id === context.activeStore.id);
  const totalSpend = storeOrders
    .filter((order) => order.status === "DELIVERED" || order.status === "PARTIALLY_DELIVERED")
    .reduce((sum, order) => sum + Number(order.totalAmount.toString()), 0);
  const lifetimeSpend = customer.orders.reduce((sum, order) => sum + Number(order.totalAmount.toString()), 0);

  const returns = await db.return.findMany({
    where: { order: { customerId: customer.id, storeId: context.activeStore.id } },
    orderBy: { requestedAt: "desc" },
    take: 10,
    select: {
      id: true,
      returnNumber: true,
      status: true,
      requestedAt: true,
      items: { select: { quantity: true } },
    },
  });

  const defaultAddress = customer.addresses[0];

  return (
    <div className="space-y-3">
      <div>
        <Link href="/customers" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Customers
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold text-slate-900">{customer.name}</h1>
          {customer.isBlocked ? <Badge tone="danger">Blocked</Badge> : null}
        </div>
        <p className="text-sm text-slate-500">
          {customer.primaryPhone}
          {customer.altPhone ? ` · ${customer.altPhone}` : ""} · customer since {formatDate(customer.createdAt)}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Order history</CardTitle>
              <span className="text-xs text-slate-500">
                {customer.orders.length} order(s) · lifetime {formatMoney(lifetimeSpend)}
              </span>
            </CardHeader>
            {customer.orders.length === 0 ? (
              <EmptyState title="No orders yet" description="Orders placed for this customer appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th className="hidden sm:table-cell">Store</th>
                      <th>Status</th>
                      <th className="text-right">Total</th>
                      <th className="hidden md:table-cell">Placed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customer.orders.map((order) => (
                      <tr key={order.id}>
                        <td>
                          <Link href={`/orders/${order.id}`} className="link font-mono text-xs">
                            {order.orderNumber}
                          </Link>
                          {order._count.returns > 0 ? (
                            <span className="ml-1 text-[10px] text-amber-600">{order._count.returns} return(s)</span>
                          ) : null}
                        </td>
                        <td className="hidden text-xs text-slate-600 sm:table-cell">{order.store.name}</td>
                        <td>
                          <Badge tone={ORDER_STATUS_TONES[order.status] ?? "neutral"}>
                            {INTERNAL_STATUS_LABELS[order.status] ?? order.status}
                          </Badge>
                        </td>
                        <td className="text-right tabular-nums">{formatMoney(order.totalAmount)}</td>
                        <td className="hidden text-xs text-slate-500 md:table-cell">{formatDateTime(order.placedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Returns in this store</CardTitle>
            </CardHeader>
            <CardBody>
              {returns.length === 0 ? (
                <p className="text-sm text-slate-500">No returns for this customer in {context.activeStore.name}.</p>
              ) : (
                <ul className="space-y-1 text-xs text-slate-700">
                  {returns.map((record) => (
                    <li key={record.id} className="flex items-center justify-between gap-2">
                      <Link href={`/orders/returns/${record.id}`} className="link font-mono">
                        {record.returnNumber}
                      </Link>
                      <span>{RETURN_STATUS_LABELS[record.status] ?? record.status}</span>
                      <span className="text-slate-500">{record.items.reduce((sum, item) => sum + item.quantity, 0)} unit(s)</span>
                      <span className="text-slate-400">{formatDate(record.requestedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-sm">
              <p className="flex justify-between text-xs text-slate-600">
                <span>Delivered spend ({context.activeStore.name})</span>
                <span className="tabular-nums">{formatMoney(totalSpend)}</span>
              </p>
              <p className="flex justify-between text-xs text-slate-600">
                <span>Orders in this store</span>
                <span className="tabular-nums">{storeOrders.length}</span>
              </p>
              {customer.email ? <p className="text-xs text-slate-500">{customer.email}</p> : null}
              {defaultAddress ? (
                <p className="pt-1 text-xs text-slate-600">
                  {defaultAddress.address}
                  <span className="block text-slate-500">
                    {[defaultAddress.area, defaultAddress.city].filter(Boolean).join(", ")}
                  </span>
                </p>
              ) : null}
              {customer.notes ? <p className="pt-1 text-xs text-slate-500">Note: {customer.notes}</p> : null}
            </CardBody>
          </Card>

          {can(context, "customers.update") ? (
            <Card>
              <CardHeader>
                <CardTitle>Edit customer</CardTitle>
              </CardHeader>
              <CardBody>
                <ActionForm action={saveCustomerAction} submitLabel="Save changes" submitSize="sm" className="space-y-2">
                  <input type="hidden" name="customerId" value={customer.id} />
                  <label>
                    <span className="field-label">Name *</span>
                    <input name="name" className="input input-sm" defaultValue={customer.name} required />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="field-label">Phone *</span>
                      <input name="primaryPhone" className="input input-sm" defaultValue={customer.primaryPhone} required />
                    </label>
                    <label>
                      <span className="field-label">Alt phone</span>
                      <input name="altPhone" className="input input-sm" defaultValue={customer.altPhone ?? ""} />
                    </label>
                  </div>
                  <label>
                    <span className="field-label">Email</span>
                    <input name="email" className="input input-sm" defaultValue={customer.email ?? ""} />
                  </label>
                  <label>
                    <span className="field-label">Address</span>
                    <input name="address" className="input input-sm" defaultValue={defaultAddress?.address ?? ""} />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="field-label">Area</span>
                      <input name="area" className="input input-sm" defaultValue={defaultAddress?.area ?? ""} />
                    </label>
                    <label>
                      <span className="field-label">City</span>
                      <input name="city" className="input input-sm" defaultValue={defaultAddress?.city ?? ""} />
                    </label>
                  </div>
                  <label>
                    <span className="field-label">Notes</span>
                    <textarea name="notes" className="input h-auto py-2" rows={2} defaultValue={customer.notes ?? ""} />
                  </label>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
