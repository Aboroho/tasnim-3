import Link from "next/link";
import { requireStoreContext } from "@/server/auth/context";
import { listSuppliers } from "@/server/services/purchases";
import { db } from "@/server/db";
import { createSupplierAction } from "@/server/actions/purchases";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { firstParam } from "@/lib/pagination";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("purchases.view");
  const params = await searchParams;
  const search = firstParam(params.q);
  const [suppliers, history] = await Promise.all([
    listSuppliers(search),
    db.purchase.findMany({
      where: { storeId: context.activeStore.id },
      orderBy: { purchaseDate: "desc" },
      take: 8,
      select: { id: true, purchaseNumber: true, purchaseDate: true, landedCostTotal: true },
    }),
  ]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Suppliers</h1>
        <p className="text-sm text-slate-500">Import partners, mostly from China. Business-wide, not store specific.</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Supplier list</CardTitle>
            <span className="text-xs text-slate-500">{suppliers.length} supplier(s)</span>
          </CardHeader>
          <CardBody className="space-y-2">
            <form method="get" action="/suppliers" className="flex gap-2">
              <input name="q" defaultValue={search ?? ""} className="input input-sm" placeholder="Search suppliers…" />
              <button type="submit" className="h-8 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white">
                Search
              </button>
            </form>
            <ul className="divide-y divide-slate-100 text-xs">
              {suppliers.map((supplier) => (
                <li key={supplier.id} className="flex flex-wrap items-center justify-between gap-1 py-1.5">
                  <div>
                    <p className="text-sm text-slate-800">{supplier.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {[supplier.contactName, supplier.phone, supplier.country].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {supplier._count?.purchases ?? 0} purchase(s)
                  </span>
                </li>
              ))}
            </ul>
            {suppliers.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">No suppliers found.</p> : null}
          </CardBody>
        </Card>

        <div className="space-y-3">
          {context.permissions.includes("purchases.create") ? (
            <Card>
              <CardHeader>
                <CardTitle>Add supplier</CardTitle>
              </CardHeader>
              <CardBody>
                <ActionForm action={createSupplierAction} submitLabel="Save supplier" submitSize="sm" resetOnSuccess className="space-y-2">
                  <label>
                    <span className="field-label">Name *</span>
                    <input name="name" className="input input-sm" required />
                  </label>
                  <label>
                    <span className="field-label">Contact</span>
                    <input name="contactName" className="input input-sm" />
                  </label>
                  <label>
                    <span className="field-label">Phone</span>
                    <input name="phone" className="input input-sm" />
                  </label>
                  <label>
                    <span className="field-label">Country</span>
                    <input name="country" className="input input-sm" defaultValue="China" />
                  </label>
                  <label>
                    <span className="field-label">Address</span>
                    <input name="address" className="input input-sm" />
                  </label>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Recent purchases</CardTitle>
              <Link href="/purchases" className="link text-xs">
                All
              </Link>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              {history.length === 0 ? (
                <p>No purchases recorded yet.</p>
              ) : (
                history.map((row) => (
                  <p key={row.id} className="flex justify-between gap-2">
                    <span>
                      <Link href={`/purchases/${row.id}`} className="link font-mono">
                        {row.purchaseNumber}
                      </Link>{" "}
                      {formatDate(row.purchaseDate)}
                    </span>
                    <span className="tabular-nums">{formatMoney(row.landedCostTotal)}</span>
                  </p>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
