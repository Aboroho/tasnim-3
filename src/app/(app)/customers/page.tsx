import Link from "next/link";
import { Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { db } from "@/server/db";
import { ListFilters } from "@/components/forms/list-filters";
import { Pagination } from "@/components/ui/pagination";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ActionForm } from "@/components/forms/action-form";
import { saveCustomerAction } from "@/server/actions/customers";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export const metadata = { title: "Customers" };

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("customers.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const search = firstParam(params.q);

  const where = search
    ? { OR: [{ name: { contains: search } }, { primaryPhone: { contains: search } }, { altPhone: { contains: search } }] }
    : {};

  const [total, rows] = await Promise.all([
    db.customer.count({ where }),
    db.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        primaryPhone: true,
        altPhone: true,
        createdAt: true,
        addresses: { orderBy: [{ isDefault: "desc" }], take: 1, select: { area: true, city: true } },
        orders: {
          where: { storeId: context.activeStore.id },
          orderBy: { placedAt: "desc" },
          take: 3,
          select: { id: true, orderNumber: true, placedAt: true, totalAmount: true, status: true },
        },
        _count: { select: { orders: true } },
      },
    }),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Customers</h1>
          <p className="text-sm text-slate-500">Business-wide customer book — shared by both stores, never duplicated by phone.</p>
        </div>
        {can(context, "customers.create") ? (
          <details className="relative">
            <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700">
              <Plus className="h-4 w-4" /> Add customer
            </summary>
            <div className="absolute right-0 z-20 mt-1 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
              <ActionForm action={saveCustomerAction} submitLabel="Save customer" submitSize="sm" resetOnSuccess className="space-y-2">
                <label>
                  <span className="field-label">Name *</span>
                  <input name="name" className="input input-sm" required />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="field-label">Phone *</span>
                    <input name="primaryPhone" className="input input-sm" inputMode="tel" required />
                  </label>
                  <label>
                    <span className="field-label">Alt phone</span>
                    <input name="altPhone" className="input input-sm" inputMode="tel" />
                  </label>
                </div>
                <label>
                  <span className="field-label">Address</span>
                  <input name="address" className="input input-sm" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="field-label">Area</span>
                    <input name="area" className="input input-sm" />
                  </label>
                  <label>
                    <span className="field-label">City</span>
                    <input name="city" className="input input-sm" />
                  </label>
                </div>
              </ActionForm>
            </div>
          </details>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Customer book</CardTitle>
          <span className="text-xs text-slate-500">{total} customer(s)</span>
        </CardHeader>
        <div className="border-b border-slate-200 p-3">
          <ListFilters fields={[{ type: "search", name: "q", placeholder: "Name or phone…" }]} />
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No customers found" description="Customers are created automatically with orders, or add one here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="hidden sm:table-cell">Area</th>
                  <th className="text-right">Orders</th>
                  <th className="hidden md:table-cell">Recent order</th>
                  <th className="hidden lg:table-cell">Since</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/customers/${row.id}`} className="link text-sm font-medium">
                        {row.name}
                      </Link>
                      <p className="text-[11px] text-slate-500">
                        {row.primaryPhone}
                        {row.altPhone ? ` · ${row.altPhone}` : ""}
                      </p>
                    </td>
                    <td className="hidden text-xs text-slate-600 sm:table-cell">
                      {[row.addresses[0]?.area, row.addresses[0]?.city].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="text-right text-xs tabular-nums text-slate-700">
                      {row.orders.length === 0 ? 0 : row._count.orders}
                      <span className="block text-[10px] text-slate-400">in this store</span>
                    </td>
                    <td className="hidden md:table-cell">
                      {row.orders[0] ? (
                        <>
                          <Link href={`/orders/${row.orders[0].id}`} className="link font-mono text-[11px]">
                            {row.orders[0].orderNumber}
                          </Link>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {formatMoney(row.orders[0].totalAmount)} · {formatDate(row.orders[0].placedAt)}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="hidden text-xs text-slate-500 lg:table-cell">{formatDate(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          searchParams={params}
          basePath="/customers"
          label="customers"
        />
      </Card>
    </div>
  );
}
