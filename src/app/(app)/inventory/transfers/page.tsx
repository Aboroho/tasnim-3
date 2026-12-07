import Link from "next/link";
import { Plus, Truck } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { db } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/dates";
import { TRANSFER_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Store transfers" };

export default async function TransfersPage() {
  const context = await requireStoreContext("transfers.view");
  const transfers = await db.stockTransfer.findMany({
    where: { OR: [{ fromStoreId: context.activeStore.id }, { toStoreId: context.activeStore.id }] },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      transferNumber: true,
      status: true,
      note: true,
      dispatchedAt: true,
      receivedAt: true,
      createdAt: true,
      fromStore: { select: { name: true } },
      toStore: { select: { name: true } },
      items: { select: { quantity: true } },
    },
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Store transfers</h1>
          <p className="text-sm text-slate-500">Stock moving between your stores — never a sale or a purchase.</p>
        </div>
        {can(context, "transfers.create") ? (
          <Link
            href="/inventory/transfers/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" /> New transfer
          </Link>
        ) : null}
      </div>

      <div className="card overflow-x-auto">
        {transfers.length === 0 ? (
          <EmptyState
            icon={Truck}
            title="No transfers yet"
            description="Move stock between stores when one store is running low."
          />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Transfer</th>
                <th>From → To</th>
                <th className="text-right">Units</th>
                <th>Status</th>
                <th className="hidden sm:table-cell">Created</th>
                <th className="hidden md:table-cell">Received</th>
              </tr>
            </thead>
            <tbody>
              {transfers.map((transfer) => (
                <tr key={transfer.id}>
                  <td>
                    <Link href={`/inventory/transfers/${transfer.id}`} className="link font-mono text-xs">
                      {transfer.transferNumber}
                    </Link>
                  </td>
                  <td className="text-xs">
                    {transfer.fromStore.name} → {transfer.toStore.name}
                  </td>
                  <td className="text-right tabular-nums">
                    {transfer.items.reduce((sum, item) => sum + item.quantity, 0)}
                  </td>
                  <td>
                    <Badge
                      tone={
                        transfer.status === "RECEIVED"
                          ? "success"
                          : transfer.status === "IN_TRANSIT"
                            ? "info"
                            : transfer.status === "CANCELLED"
                              ? "muted"
                              : "neutral"
                      }
                    >
                      {TRANSFER_STATUS_LABELS[transfer.status] ?? transfer.status}
                    </Badge>
                  </td>
                  <td className="hidden whitespace-nowrap text-xs sm:table-cell">{formatDateTime(transfer.createdAt)}</td>
                  <td className="hidden whitespace-nowrap text-xs md:table-cell">{formatDateTime(transfer.receivedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
