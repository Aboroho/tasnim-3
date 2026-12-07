import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { getReturnDetail } from "@/server/services/returns";
import { NotFoundError } from "@/server/errors";
import { ActionForm } from "@/components/forms/action-form";
import { receiveReturnAction } from "@/server/actions/returns";
import { ReturnInspectForm } from "@/features/orders/return-inspect-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/dates";
import { RETURN_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Return" };

export default async function ReturnDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("returns.view");

  let record: Awaited<ReturnType<typeof getReturnDetail>>;
  try {
    record = await getReturnDetail(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (record.order.store.id !== context.activeStore.id) notFound();

  const needsReceipt = record.status === "PENDING" || record.status === "AWAITING_PHYSICAL_RECEIPT";
  const canReceive = can(context, "returns.receive");
  const canInspect = can(context, "returns.inspect");
  const uninspected = record.items.filter((item) => !item.inspection);

  return (
    <div className="space-y-3">
      <div>
        <Link href="/orders/returns" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Returns
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-semibold text-slate-900">{record.returnNumber}</h1>
          <Badge tone={record.status === "INSPECTED" ? "success" : needsReceipt ? "warning" : "info"}>
            {RETURN_STATUS_LABELS[record.status] ?? record.status}
          </Badge>
        </div>
        <p className="text-sm text-slate-500">
          Order{" "}
          <Link href={`/orders/${record.order.id}`} className="link font-mono">
            {record.order.orderNumber}
          </Link>{" "}
          · {record.order.customerName} · {record.order.customerPhone}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Returned items</CardTitle>
              <span className="text-xs text-slate-500">
                {record.items.reduce((sum, item) => sum + item.quantity, 0)} unit(s)
              </span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Accepted</th>
                    <th className="text-right">Rejected</th>
                    <th className="hidden sm:table-cell">Inspection</th>
                  </tr>
                </thead>
                <tbody>
                  {record.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <p className="text-sm font-medium text-slate-800">{item.variant.product.name}</p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-mono">{item.variant.sku}</span>
                          {item.variant.attributesText ? ` · ${item.variant.attributesText}` : ""}
                        </p>
                        {item.reason ? <p className="text-[11px] text-amber-700">{item.reason}</p> : null}
                      </td>
                      <td className="text-right tabular-nums">{item.quantity}</td>
                      <td className="text-right tabular-nums text-emerald-700">{item.acceptedQty}</td>
                      <td className="text-right tabular-nums text-red-600">{item.rejectedQty}</td>
                      <td className="hidden text-xs text-slate-600 sm:table-cell">
                        {item.inspection ? (
                          <>
                            <p>{item.inspection.result.toLowerCase().replaceAll("_", " ")}</p>
                            <p className="text-[11px] text-slate-500">{formatDateTime(item.inspection.inspectedAt)}</p>
                            {item.inspection.note ? (
                              <p className="text-[11px] text-slate-500">{item.inspection.note}</p>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-slate-400">Pending inspection</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <PackageCheck className="h-4 w-4 text-slate-400" /> Inspection
              </CardTitle>
              <span className="text-xs text-slate-500">
                Accepted units return to sellable stock; rejected units stay out of availability
              </span>
            </CardHeader>
            <CardBody>
              {!canInspect ? (
                <p className="text-sm text-slate-600">You do not have permission to inspect returns.</p>
              ) : needsReceipt ? (
                <p className="text-sm text-slate-600">
                  Record the physical receipt first. Returns from the courier stay in returns-awaiting-receipt until
                  they are physically checked in.
                </p>
              ) : uninspected.length === 0 ? (
                <p className="text-sm text-emerald-700">All lines inspected.</p>
              ) : (
                <ReturnInspectForm
                  returnId={record.id}
                  lines={record.items.map((item) => ({
                    id: item.id,
                    sku: item.variant.sku,
                    productName: item.variant.product.name,
                    attributesText: item.variant.attributesText,
                    quantity: item.quantity,
                    alreadyInspected: Boolean(item.inspection),
                  }))}
                />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              <p>
                <span className="text-slate-400">Requested</span> {formatDateTime(record.requestedAt)}
              </p>
              <p>
                <span className="text-slate-400">Received</span> {formatDateTime(record.receivedAt)}
              </p>
              <p>
                <span className="text-slate-400">Inspected</span> {formatDateTime(record.inspectedAt)}
              </p>
              {record.courierReturnStatus ? (
                <p>
                  <span className="text-slate-400">Courier return status</span> {record.courierReturnStatus}
                </p>
              ) : null}
              {record.reason ? <p className="pt-1">Reason: {record.reason}</p> : null}
              {record.note ? <p>Note: {record.note}</p> : null}
            </CardBody>
          </Card>

          {needsReceipt && canReceive ? (
            <Card>
              <CardHeader>
                <CardTitle>Physical receipt</CardTitle>
              </CardHeader>
              <CardBody>
                <ActionForm action={receiveReturnAction} submitLabel="Mark physically received" submitSize="sm">
                  <input type="hidden" name="returnId" value={record.id} />
                  <label>
                    <span className="field-label">Courier return status (from provider)</span>
                    <input
                      name="courierReturnStatus"
                      className="input input-sm"
                      placeholder="e.g. cancelled_return_received"
                    />
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Couriers are the source of truth for returns; do not type a status the provider has not reported.
                  </p>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
