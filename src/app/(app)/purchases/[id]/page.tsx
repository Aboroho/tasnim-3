import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { can, requireStoreContext } from "@/server/auth/context";
import { getPurchaseDetail } from "@/server/services/purchases";
import { NotFoundError } from "@/server/errors";
import { ActionForm } from "@/components/forms/action-form";
import { confirmPurchaseAction } from "@/server/actions/purchases";
import { ReceivePurchaseForm } from "@/features/purchases/receive-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PURCHASE_STATUS_LABELS } from "@/lib/constants";

export const metadata = { title: "Purchase" };

export default async function PurchaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireStoreContext("purchases.view");

  let purchase: Awaited<ReturnType<typeof getPurchaseDetail>>;
  try {
    purchase = await getPurchaseDetail(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (purchase.store.id !== context.activeStore.id) notFound();

  const canReceive = can(context, "purchases.receive");
  const canConfirm = can(context, "purchases.confirm");
  const outstanding = purchase.items.reduce(
    (sum, item) => sum + Math.max(0, item.orderedQty - item.receivedQty),
    0,
  );
  const itemGroups = Array.from(
    purchase.items.reduce((groups, item) => {
      const name = item.variant.product.name;
      const group = groups.get(name) ?? [];
      group.push(item);
      groups.set(name, group);
      return groups;
    }, new Map<string, typeof purchase.items>()),
  );

  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/purchases"
          className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Purchases
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-semibold text-slate-900">
            {purchase.purchaseNumber}
          </h1>
          <Badge
            tone={
              purchase.status === "RECEIVED"
                ? "success"
                : purchase.status === "PARTIALLY_RECEIVED"
                  ? "warning"
                  : purchase.status === "CANCELLED"
                    ? "danger"
                    : purchase.status === "CONFIRMED"
                      ? "info"
                      : "neutral"
            }
          >
            {PURCHASE_STATUS_LABELS[purchase.status] ?? purchase.status}
          </Badge>
        </div>
        <p className="text-sm text-slate-500">
          {purchase.supplier.name} · {formatDate(purchase.purchaseDate)} · {purchase.store.name}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Items &amp; landed cost</CardTitle>
              <span className="text-xs text-slate-500">{outstanding} unit(s) outstanding</span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Variant</th>
                    <th className="text-right">Ordered</th>
                    <th className="text-right">Received</th>
                    <th className="text-right">Unit cost</th>
                    <th className="text-right">Allocated</th>
                    <th className="text-right">Landed / unit</th>
                  </tr>
                </thead>
                <tbody>
                  {itemGroups.map(([productName, items]) => (
                    <Fragment key={productName}>
                      <tr className="bg-slate-50">
                        <td colSpan={6} className="text-xs font-semibold text-slate-800">
                          {productName}
                        </td>
                      </tr>
                      {items.map((item) => {
                        const units = Math.max(1, item.orderedQty);
                        const landedUnit = item.unitCost.plus(item.allocatedCost.div(units));
                        return (
                          <tr key={item.id}>
                            <td>
                              <p className="pl-4 text-xs text-slate-600">
                                <span className="font-mono">{item.variant.sku}</span>
                                {item.variant.attributesText
                                  ? ` · ${item.variant.attributesText}`
                                  : ""}
                              </p>
                            </td>
                            <td className="text-right tabular-nums">{item.orderedQty}</td>
                            <td className="text-right tabular-nums">{item.receivedQty}</td>
                            <td className="text-right tabular-nums">
                              {formatMoney(item.unitCost)}
                            </td>
                            <td className="text-right tabular-nums text-slate-500">
                              {formatMoney(item.allocatedCost)}
                            </td>
                            <td className="text-right tabular-nums font-medium">
                              {formatMoney(landedUnit)}
                            </td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-1 border-t border-slate-200 p-3 text-xs text-slate-600 sm:grid-cols-2">
              <p className="flex justify-between">
                <span>Goods subtotal</span>
                <span className="tabular-nums">{formatMoney(purchase.subtotal)}</span>
              </p>
              <p className="flex justify-between">
                <span>Additional costs</span>
                <span className="tabular-nums">{formatMoney(purchase.additionalCostTotal)}</span>
              </p>
              <p className="flex justify-between font-semibold text-slate-900 sm:col-start-2">
                <span>Landed cost</span>
                <span className="tabular-nums">{formatMoney(purchase.landedCostTotal)}</span>
              </p>
            </div>
          </Card>

          {purchase.additionalCosts.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Additional costs</CardTitle>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Label</th>
                      <th>Type</th>
                      <th>Method</th>
                      <th className="text-right">Amount</th>
                      <th>In valuation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchase.additionalCosts.map((cost) => (
                      <tr key={cost.id}>
                        <td className="text-sm text-slate-800">{cost.label}</td>
                        <td className="text-xs text-slate-600">{cost.type.toLowerCase()}</td>
                        <td className="text-xs text-slate-600">
                          {cost.allocationMethod.toLowerCase().replaceAll("_", " ")}
                        </td>
                        <td className="text-right tabular-nums">{formatMoney(cost.amount)}</td>
                        <td className="text-xs text-slate-600">
                          {cost.includeInValuation ? "Yes" : "No"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <PackageCheck className="h-4 w-4 text-slate-400" /> Receive stock
              </CardTitle>
              <span className="text-xs text-slate-500">
                Partial receiving updates WAC only for the units received
              </span>
            </CardHeader>
            <CardBody>
              {purchase.status === "DRAFT" ? (
                <p className="text-sm text-slate-600">
                  Confirm the purchase before receiving stock.
                </p>
              ) : purchase.status === "RECEIVED" ? (
                <p className="text-sm text-emerald-700">
                  All units received. This purchase is closed.
                </p>
              ) : purchase.status === "CANCELLED" ? (
                <p className="text-sm text-slate-600">This purchase was cancelled.</p>
              ) : !canReceive ? (
                <p className="text-sm text-slate-600">
                  You do not have permission to receive stock.
                </p>
              ) : (
                <ReceivePurchaseForm
                  purchaseId={purchase.id}
                  lines={purchase.items.map((item) => ({
                    id: item.id,
                    sku: item.variant.sku,
                    productName: item.variant.product.name,
                    attributesText: item.variant.attributesText,
                    orderedQty: item.orderedQty,
                    receivedQty: item.receivedQty,
                    unitCost: item.unitCost.toString(),
                    allocatedCost: item.allocatedCost.toString(),
                  }))}
                />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Supplier</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-sm text-slate-700">
              <p className="font-medium">{purchase.supplier.name}</p>
              {purchase.supplier.phone ? (
                <p className="text-xs text-slate-500">{purchase.supplier.phone}</p>
              ) : null}
              {purchase.notes ? (
                <p className="pt-1 text-xs text-slate-500">Note: {purchase.notes}</p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              <p>
                <span className="text-slate-400">Created</span> {formatDateTime(purchase.createdAt)}
              </p>
              <p>
                <span className="text-slate-400">Confirmed</span>{" "}
                {formatDateTime(purchase.confirmedAt)}
              </p>
              <p>
                <span className="text-slate-400">Completed</span>{" "}
                {formatDateTime(purchase.receivedCompleteAt)}
              </p>
            </CardBody>
          </Card>

          {purchase.status === "DRAFT" && canConfirm ? (
            <Card>
              <CardHeader>
                <CardTitle>Confirm purchase</CardTitle>
              </CardHeader>
              <CardBody>
                <ActionForm
                  action={confirmPurchaseAction}
                  submitLabel="Confirm purchase"
                  submitSize="sm"
                >
                  <input type="hidden" name="purchaseId" value={purchase.id} />
                  <p className="text-[11px] text-slate-500">
                    Confirming locks the lines and cost allocation, and allows receiving.
                  </p>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Receipts</CardTitle>
              <span className="text-xs text-slate-500">{purchase.receipts.length}</span>
            </CardHeader>
            <CardBody className="space-y-2 text-xs text-slate-600">
              {purchase.receipts.length === 0 ? (
                <p>No receipts yet.</p>
              ) : (
                purchase.receipts.map((receipt) => (
                  <div key={receipt.id} className="rounded-lg border border-slate-200 p-2">
                    <p className="flex justify-between font-medium text-slate-800">
                      <span className="font-mono">{receipt.receiptNumber}</span>
                      <span>{receipt.totalQty} unit(s)</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatDateTime(receipt.receivedAt)}
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {receipt.items.map((item, index) => (
                        <li key={`${receipt.id}-${index}`} className="flex justify-between">
                          <span className="font-mono">{item.purchaseItem.variant.sku}</span>
                          <span className="tabular-nums">
                            {item.quantity} @ {formatMoney(item.unitLandedCost)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {receipt.note ? (
                      <p className="mt-1 text-[11px] text-slate-500">{receipt.note}</p>
                    ) : null}
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
