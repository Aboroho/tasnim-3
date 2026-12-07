import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStoreContext } from "@/server/auth/context";
import { paymentHistory } from "@/server/services/payments";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";

export const metadata = { title: "Settlement history" };

export default async function PaymentHistoryPage() {
  await requireStoreContext("payments.view");
  const allocations = await paymentHistory(100);

  return (
    <div className="space-y-3">
      <div>
        <Link href="/payments" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Payments
        </Link>
        <h1 className="text-lg font-semibold text-slate-900">Settlement history</h1>
        <p className="text-sm text-slate-500">
          Every confirmed allocation, newest first. History is append-only — repeated settlements accumulate.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Allocations</CardTitle>
          <span className="text-xs text-slate-500">{allocations.length} record(s)</span>
        </CardHeader>
        {allocations.length === 0 ? (
          <EmptyState title="No confirmed settlements yet" description="Confirm a fetched payment to create allocations." />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Order</th>
                  <th className="text-right">Collected</th>
                  <th className="text-right">Courier</th>
                  <th className="text-right">Net payable</th>
                  <th className="hidden sm:table-cell">Settlement date</th>
                  <th className="hidden md:table-cell">Confirmed</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map((allocation) => (
                  <tr key={allocation.id}>
                    <td className="font-mono text-[11px] text-slate-700">{allocation.paymentBatchRef}</td>
                    <td>
                      <Link href={`/orders/${allocation.order.id}`} className="link font-mono text-[11px]">
                        {allocation.order.orderNumber}
                      </Link>
                      <p className="text-[11px] text-slate-500">{allocation.order.customerName}</p>
                    </td>
                    <td className="text-right tabular-nums">{formatMoney(allocation.collectedAmount)}</td>
                    <td className="text-right tabular-nums text-slate-500">{formatMoney(allocation.courierCharge)}</td>
                    <td className="text-right tabular-nums font-medium">{formatMoney(allocation.netPayable)}</td>
                    <td className="hidden text-xs text-slate-600 sm:table-cell">{formatDateTime(allocation.settlementDate)}</td>
                    <td className="hidden text-xs text-slate-500 md:table-cell">{formatDateTime(allocation.confirmedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
