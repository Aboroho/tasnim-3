import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { listPayments } from "@/server/services/payments";
import { ActionForm } from "@/components/forms/action-form";
import { fetchPaymentAction } from "@/server/actions/payments";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { firstParam, readPage, readPageSize } from "@/lib/pagination";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PAYMENT_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Payments" };

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireStoreContext("payments.view");
  const params = await searchParams;
  const page = readPage(params);
  const pageSize = readPageSize(params);
  const status = firstParam(params.status);
  const search = firstParam(params.q);

  const { rows, total } = await listPayments({ status, search, page, pageSize });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Payments</h1>
          <p className="text-sm text-slate-500">
            Courier settlements: fetch a Steadfast payment, review every line, then confirm the allocation.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/payments/history"
            className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            History
          </Link>
          {can(context, "payments.create") ? (
            <Link
              href="/payments/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" /> Fetch payment
            </Link>
          ) : null}
        </div>
      </div>

      {can(context, "payments.create") ? (
        <Card>
          <CardHeader>
            <CardTitle>Fetch a settlement</CardTitle>
            <span className="text-xs text-slate-500">Payment ID from the Steadfast portal, e.g. SFC-88213</span>
          </CardHeader>
          <div className="p-3">
            <ActionForm action={fetchPaymentAction} submitLabel="Fetch payment" submitSize="sm" className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="field-label">Payment ID</span>
                <input name="paymentId" className="input" placeholder="SFC-88213" required autoComplete="off" />
              </label>
              <span className="hidden text-[11px] text-slate-500 sm:block">
                Refetching an existing payment is safe — snapshots are appended and lines are re-matched.
              </span>
            </ActionForm>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Settlement batches</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {["", "DRAFT", "REVIEWED", "CONFIRMED"].map((value) => (
              <Link
                key={value || "all"}
                href={value ? `/payments?status=${value}` : "/payments"}
                className={
                  (status ?? "") === value
                    ? "rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-medium text-white"
                    : "rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                }
              >
                {value ? PAYMENT_STATUS_LABELS[value] ?? value : "All"}
              </Link>
            ))}
          </div>
        </CardHeader>

        {rows.length === 0 ? (
          <EmptyState
            title="No settlements fetched yet"
            description="Fetch a payment ID to create the first review batch."
            action={
              can(context, "payments.create") ? (
                <Link href="/payments/new" className="link text-sm">
                  Fetch payment
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Payment ID</th>
                  <th>Status</th>
                  <th className="text-right">Collected</th>
                  <th className="text-right">Courier charges</th>
                  <th className="text-right">Net payable</th>
                  <th className="hidden sm:table-cell text-right">Lines</th>
                  <th className="hidden md:table-cell">Paid</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/payments/${row.id}`} className="link font-mono text-xs">
                        {row.paymentId}
                      </Link>
                      <p className="text-[11px] text-slate-500">Fetched {formatDateTime(row.fetchedAt)}</p>
                    </td>
                    <td>
                      <Badge tone={row.status === "CONFIRMED" ? "success" : row.status === "VOID" ? "danger" : "warning"}>
                        {PAYMENT_STATUS_LABELS[row.status] ?? row.status}
                      </Badge>
                    </td>
                    <td className="text-right tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="text-right tabular-nums text-slate-500">{formatMoney(row.courierCharges)}</td>
                    <td className="text-right tabular-nums font-medium">{formatMoney(row.total)}</td>
                    <td className="hidden text-right text-xs tabular-nums text-slate-600 sm:table-cell">
                      {row._count.lines} / {row._count.allocations} allocated
                    </td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">{formatDate(row.providerPaidAt)}</td>
                    <td>
                      <Link href={`/payments/${row.id}`} className="inline-flex items-center text-slate-400 hover:text-slate-700">
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </td>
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
          basePath="/payments"
          label="payments"
        />
      </Card>
    </div>
  );
}
