import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { db } from "@/server/db";
import { ActionForm } from "@/components/forms/action-form";
import { dispatchTransferAction, receiveTransferAction } from "@/server/actions/inventory";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/dates";
import { TRANSFER_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Transfer" };

export default async function TransferDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("transfers.view");

  const transfer = await db.stockTransfer.findUnique({
    where: { id },
    select: {
      id: true,
      transferNumber: true,
      status: true,
      note: true,
      createdAt: true,
      dispatchedAt: true,
      receivedAt: true,
      fromStore: { select: { id: true, name: true } },
      toStore: { select: { id: true, name: true } },
      items: {
        select: {
          id: true,
          quantity: true,
          receivedQuantity: true,
          variant: {
            select: { sku: true, attributesText: true, product: { select: { name: true } } },
          },
        },
      },
    },
  });
  if (!transfer) notFound();
  const itemGroups = Array.from(
    transfer.items.reduce((groups, item) => {
      const name = item.variant.product.name;
      const group = groups.get(name) ?? [];
      group.push(item);
      groups.set(name, group);
      return groups;
    }, new Map<string, typeof transfer.items>()),
  );

  const canDispatch =
    transfer.status === "DRAFT" &&
    transfer.fromStore.id === context.activeStore.id &&
    can(context, "transfers.create");
  const canReceive =
    transfer.status === "IN_TRANSIT" &&
    transfer.toStore.id === context.activeStore.id &&
    can(context, "transfers.receive");

  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/inventory/transfers"
          className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Transfers
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-semibold text-slate-900">
            {transfer.transferNumber}
          </h1>
          <Badge
            tone={
              transfer.status === "RECEIVED"
                ? "success"
                : transfer.status === "IN_TRANSIT"
                  ? "info"
                  : "neutral"
            }
          >
            {TRANSFER_STATUS_LABELS[transfer.status] ?? transfer.status}
          </Badge>
        </div>
        <p className="text-sm text-slate-500">
          {transfer.fromStore.name} → {transfer.toStore.name} · created{" "}
          {formatDateTime(transfer.createdAt)}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Items</CardTitle>
          </CardHeader>
          <table className="data-table">
            <thead>
              <tr>
                <th>Product / SKU</th>
                <th className="text-right">Sent</th>
                <th className="text-right">Received</th>
              </tr>
            </thead>
            <tbody>
              {itemGroups.map(([productName, items]) => (
                <Fragment key={productName}>
                  <tr className="bg-slate-50">
                    <td colSpan={3} className="text-xs font-semibold text-slate-800">
                      {productName}
                    </td>
                  </tr>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <p className="pl-4 font-mono text-xs text-slate-700">
                          {item.variant.sku} · {item.variant.attributesText ?? "—"}
                        </p>
                      </td>
                      <td className="text-right tabular-nums">{item.quantity}</td>
                      <td className="text-right tabular-nums">{item.receivedQuantity}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Actions</CardTitle>
          </CardHeader>
          <CardBody className="space-y-3 text-sm text-slate-600">
            {transfer.note ? <p className="text-xs text-slate-500">Note: {transfer.note}</p> : null}
            <p className="text-xs">Dispatched: {formatDateTime(transfer.dispatchedAt)}</p>
            <p className="text-xs">Received: {formatDateTime(transfer.receivedAt)}</p>

            {canDispatch ? (
              <ActionForm
                action={dispatchTransferAction}
                submitLabel="Confirm dispatch"
                submitSize="sm"
              >
                <input type="hidden" name="transferId" value={transfer.id} />
                <p className="text-xs text-slate-500">
                  This reduces stock at {transfer.fromStore.name} and marks the units in transit.
                </p>
              </ActionForm>
            ) : null}

            {canReceive ? (
              <ActionForm
                action={receiveTransferAction}
                submitLabel="Confirm receipt"
                submitSize="sm"
              >
                <input type="hidden" name="transferId" value={transfer.id} />
                <p className="text-xs text-slate-500">
                  Adds the transferred units to {transfer.toStore.name} and closes the transfer.
                </p>
              </ActionForm>
            ) : null}

            {!canDispatch && !canReceive ? (
              <p className="text-xs text-slate-500">
                No action is available for you on this transfer.
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
