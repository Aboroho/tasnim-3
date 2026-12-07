import { requireStoreContext } from "@/server/auth/context";
import { listAuditLog } from "@/server/services/audit";
import { ListFilters } from "@/components/forms/list-filters";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatDateTime } from "@/lib/dates";

export const metadata = { title: "Audit history" };

const ENTITY_TYPES = [
  "Order",
  "OrderItem",
  "Purchase",
  "PurchaseReceipt",
  "InventoryBalance",
  "InventoryAdjustment",
  "StoreTransfer",
  "Return",
  "Exchange",
  "Payment",
  "PaymentSettlementLine",
  "Product",
  "ProductVariant",
  "Customer",
  "User",
  "Role",
  "Employee",
  "SystemSetting",
  "SalesChannel",
  "CourierBooking",
];

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStoreContext("audit.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const entityType = firstParam(params.entityType);

  const { rows, total } = await listAuditLog({ entityType, page, pageSize });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Audit history</h1>
        <p className="text-sm text-slate-500">
          Append-only record of sensitive changes: {total} event(s). Financial and inventory writes always record the
          actor and the affected entity.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Events</CardTitle>
        </CardHeader>
        <div className="border-b border-slate-200 p-3">
          <ListFilters
            fields={[
              {
                type: "select",
                name: "entityType",
                label: "Entity",
                options: ENTITY_TYPES.map((type) => ({ value: type, label: type })),
              },
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No audit events yet" description="Actions such as receiving, dispatching and confirming settlements appear here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((row) => (
              <li key={row.id} className="space-y-1 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p className="font-medium text-slate-800">
                    {row.action}{" "}
                    <span className="font-normal text-slate-500">
                      {row.entityType} <span className="font-mono text-[10px] text-slate-400">{(row.entityId ?? "").slice(0, 10)}…</span>
                    </span>
                  </p>
                  <p className="text-slate-400">{formatDateTime(row.createdAt)}</p>
                </div>
                <p className="text-slate-500">
                  by {row.actor?.name ?? "system"}
                  {row.actor?.email ? ` (${row.actor.email})` : ""}
                </p>
                {row.after ? (
                  <p className="break-words rounded bg-slate-50 px-1.5 py-1 font-mono text-[10px] text-slate-600">
                    {JSON.stringify(row.after).slice(0, 240)}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          searchParams={params}
          basePath="/settings/audit"
          label="events"
        />
      </Card>
    </div>
  );
}
