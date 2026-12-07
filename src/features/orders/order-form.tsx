"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2, PackagePlus, Plus, Trash2 } from "lucide-react";
import { createOrderAction } from "@/server/actions/orders";
import { ProductPicker, type PickedItem, type PickerProduct } from "@/features/orders/product-picker";
import { formatPaisa, parseAmountToPaisa } from "@/lib/money-format";
import { cn } from "@/lib/utils";

type Channel = { id: string; name: string };

export function OrderForm({
  products,
  channels,
  today,
  initialChannelId,
  initialShipping,
}: {
  products: PickerProduct[];
  channels: Channel[];
  today: string;
  initialChannelId: string;
  initialShipping: string;
}) {
  const [state, formAction, pending] = useActionState(createOrderAction, null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [items, setItems] = useState<PickedItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAltPhone, setCustomerAltPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [channelId, setChannelId] = useState(initialChannelId);
  const [placedAt, setPlacedAt] = useState(today);
  const [orderDiscount, setOrderDiscount] = useState("");
  const [shippingCharge, setShippingCharge] = useState(initialShipping);
  const [packagingCharge, setPackagingCharge] = useState("");
  const [codAmount, setCodAmount] = useState("");
  const [notes, setNotes] = useState("");

  const totals = useMemo(() => {
    let subtotal = 0;
    let lineDiscounts = 0;
    for (const item of items) {
      const unit = parseAmountToPaisa(item.unitPrice) ?? 0;
      const discount = parseAmountToPaisa(item.lineDiscount) ?? 0;
      subtotal += unit * item.quantity;
      lineDiscounts += discount;
    }
    const orderDisc = parseAmountToPaisa(orderDiscount) ?? 0;
    const shipping = parseAmountToPaisa(shippingCharge) ?? 0;
    const packaging = parseAmountToPaisa(packagingCharge) ?? 0;
    const total = subtotal - lineDiscounts - orderDisc + shipping + packaging;
    return { subtotal, lineDiscounts, orderDiscount: orderDisc, shipping, packaging, total };
  }, [items, orderDiscount, packagingCharge, shippingCharge]);

  const payload = useMemo(
    () =>
      JSON.stringify({
        customerName,
        customerPhone,
        customerAltPhone: customerAltPhone || null,
        deliveryAddress,
        deliveryArea: deliveryArea || null,
        deliveryCity: deliveryCity || null,
        channelId,
        placedAt,
        items: items.map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineDiscount: item.lineDiscount || "0",
        })),
        orderDiscount: orderDiscount || "0",
        shippingCharge: shippingCharge || "0",
        packagingCharge: packagingCharge || "0",
        codAmount: codAmount === "" ? null : codAmount,
        notes: notes || null,
      }),
    [
      channelId,
      codAmount,
      customerAltPhone,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryArea,
      deliveryCity,
      items,
      notes,
      orderDiscount,
      packagingCharge,
      placedAt,
      shippingCharge,
    ],
  );

  const updateItem = (variantId: string, patch: Partial<PickedItem>) =>
    setItems((current) => current.map((item) => (item.variantId === variantId ? { ...item, ...patch } : item)));

  const errorFor = (field: string) => (state && !state.ok ? state.fieldErrors?.[field]?.[0] : undefined);
  const generalError = state && !state.ok ? state.error : null;

  return (
    <>
      <form action={formAction} className="space-y-3 pb-28 lg:pb-0">
        <input type="hidden" name="payload" value={payload} />

        {generalError ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {generalError}
          </p>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            <section className="card card-pad space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Customer &amp; delivery</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="field-label" htmlFor="customerName">
                    Customer name *
                  </label>
                  <input
                    id="customerName"
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    className="input"
                    required
                    autoComplete="off"
                  />
                  {errorFor("customerName") ? (
                    <p className="mt-1 text-xs text-red-600">{errorFor("customerName")}</p>
                  ) : null}
                </div>
                <div>
                  <label className="field-label" htmlFor="customerPhone">
                    Phone *
                  </label>
                  <input
                    id="customerPhone"
                    value={customerPhone}
                    onChange={(event) => setCustomerPhone(event.target.value)}
                    className="input"
                    inputMode="tel"
                    placeholder="01XXXXXXXXX"
                    required
                    autoComplete="off"
                  />
                  {errorFor("customerPhone") ? (
                    <p className="mt-1 text-xs text-red-600">{errorFor("customerPhone")}</p>
                  ) : null}
                </div>
                <div>
                  <label className="field-label" htmlFor="customerAltPhone">
                    Alternative phone
                  </label>
                  <input
                    id="customerAltPhone"
                    value={customerAltPhone}
                    onChange={(event) => setCustomerAltPhone(event.target.value)}
                    className="input"
                    inputMode="tel"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="channelId">
                    Sales channel *
                  </label>
                  <select
                    id="channelId"
                    value={channelId}
                    onChange={(event) => setChannelId(event.target.value)}
                    className="input"
                    required
                  >
                    <option value="">Select…</option>
                    {channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        {channel.name}
                      </option>
                    ))}
                  </select>
                  {errorFor("channelId") ? (
                    <p className="mt-1 text-xs text-red-600">{errorFor("channelId")}</p>
                  ) : null}
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label" htmlFor="deliveryAddress">
                    Delivery address *
                  </label>
                  <textarea
                    id="deliveryAddress"
                    value={deliveryAddress}
                    onChange={(event) => setDeliveryAddress(event.target.value)}
                    rows={2}
                    className="input h-auto py-2"
                    required
                  />
                  {errorFor("deliveryAddress") ? (
                    <p className="mt-1 text-xs text-red-600">{errorFor("deliveryAddress")}</p>
                  ) : null}
                </div>
                <div>
                  <label className="field-label" htmlFor="deliveryArea">
                    Area
                  </label>
                  <input
                    id="deliveryArea"
                    value={deliveryArea}
                    onChange={(event) => setDeliveryArea(event.target.value)}
                    className="input"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="deliveryCity">
                    City
                  </label>
                  <input
                    id="deliveryCity"
                    value={deliveryCity}
                    onChange={(event) => setDeliveryCity(event.target.value)}
                    className="input"
                  />
                </div>
              </div>
            </section>

            <section className="card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Products</h2>
                  <p className="text-xs text-slate-500">Stock is reserved as soon as the order is saved.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
                >
                  <PackagePlus className="h-4 w-4" /> Add product
                </button>
              </div>

              {items.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <p className="text-sm font-medium text-slate-700">No products yet</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Open the picker to choose products, attributes and quantities.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"
                  >
                    <Plus className="h-4 w-4" /> Add first product
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <li key={item.variantId} className="space-y-2 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">{item.productName}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-mono">{item.sku}</span>
                            {item.attributesText ? ` · ${item.attributesText}` : ""} · {item.available} available
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setItems((current) => current.filter((entry) => entry.variantId !== item.variantId))}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block">
                          <span className="field-label">Qty</span>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, item.available)}
                            value={item.quantity}
                            onChange={(event) =>
                              updateItem(item.variantId, {
                                quantity: Math.max(1, Math.min(item.available, Number(event.target.value) || 1)),
                              })
                            }
                            className="input input-sm"
                          />
                        </label>
                        <label className="block">
                          <span className="field-label">Unit price</span>
                          <input
                            value={item.unitPrice}
                            onChange={(event) => updateItem(item.variantId, { unitPrice: event.target.value })}
                            inputMode="decimal"
                            className="input input-sm"
                          />
                        </label>
                        <label className="block">
                          <span className="field-label">Line discount</span>
                          <input
                            value={item.lineDiscount}
                            onChange={(event) => updateItem(item.variantId, { lineDiscount: event.target.value })}
                            inputMode="decimal"
                            className="input input-sm"
                          />
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <aside className="space-y-3">
            <section className="card card-pad space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Charges</h2>
              <div>
                <label className="field-label" htmlFor="placedAt">
                  Order date
                </label>
                <input
                  id="placedAt"
                  type="date"
                  value={placedAt}
                  onChange={(event) => setPlacedAt(event.target.value)}
                  className="input"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="field-label" htmlFor="orderDiscount">
                    Order discount
                  </label>
                  <input
                    id="orderDiscount"
                    value={orderDiscount}
                    onChange={(event) => setOrderDiscount(event.target.value)}
                    inputMode="decimal"
                    className="input"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="shippingCharge">
                    Shipping
                  </label>
                  <input
                    id="shippingCharge"
                    value={shippingCharge}
                    onChange={(event) => setShippingCharge(event.target.value)}
                    inputMode="decimal"
                    className="input"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="packagingCharge">
                    Packaging
                  </label>
                  <input
                    id="packagingCharge"
                    value={packagingCharge}
                    onChange={(event) => setPackagingCharge(event.target.value)}
                    inputMode="decimal"
                    className="input"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="codAmount">
                    COD amount
                  </label>
                  <input
                    id="codAmount"
                    value={codAmount}
                    onChange={(event) => setCodAmount(event.target.value)}
                    inputMode="decimal"
                    className="input"
                    placeholder={formatPaisa(totals.total)}
                  />
                </div>
              </div>
              <div>
                <label className="field-label" htmlFor="notes">
                  Notes
                </label>
                <textarea
                  id="notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={2}
                  className="input h-auto py-2"
                  placeholder="Delivery instructions, reference…"
                />
              </div>
            </section>

            <section className="card card-pad space-y-1 text-sm">
              <h2 className="text-sm font-semibold text-slate-900">Summary</h2>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatPaisa(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Line discounts</span>
                <span className="tabular-nums">−{formatPaisa(totals.lineDiscounts)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Order discount</span>
                <span className="tabular-nums">−{formatPaisa(totals.orderDiscount)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Shipping + packaging</span>
                <span className="tabular-nums">{formatPaisa(totals.shipping + totals.packaging)}</span>
              </div>
              <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                <span>Total</span>
                <span className="tabular-nums">{formatPaisa(totals.total)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>COD (default = total)</span>
                <span className="tabular-nums">
                  {formatPaisa(parseAmountToPaisa(codAmount) ?? totals.total)}
                </span>
              </div>
            </section>

            <div className="hidden justify-end lg:flex">
              <button
                type="submit"
                disabled={pending || items.length === 0}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save order &amp; reserve stock
              </button>
            </div>
          </aside>
        </div>

        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                {items.length} item(s) · total
              </p>
              <p className="text-base font-semibold tabular-nums text-slate-900">{formatPaisa(totals.total)}</p>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700",
              )}
            >
              <Plus className="h-4 w-4" /> Add
            </button>
            <button
              type="submit"
              disabled={pending || items.length === 0}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white disabled:opacity-60"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save order
            </button>
          </div>
        </div>
      </form>

      <ProductPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        products={products}
        selectedVariantIds={items.map((item) => item.variantId)}
        onAdd={(item) => setItems((current) => [...current, item])}
      />
    </>
  );
}
