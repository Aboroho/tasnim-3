# Operations guide

Day-to-day procedures for the people using the app. No accounting features are included — this is an operational
system for selling, shipping, receiving and settling.

## Daily rhythm

| Time | Who | What |
| --- | --- | --- |
| Morning | Sales | Check the dashboard: pending orders, low stock, unsettled orders |
| Morning | Inventory | Confirm purchase receipts that arrived, transfer stock between stores if needed |
| Through the day | Sales | Enter orders (single or bulk), confirm them, book couriers |
| Early evening | Inventory | Confirm dispatch for everything physically handed to the courier |
| Next morning | Manager | Record delivery outcomes from the courier report, create returns/exchanges |
| When courier pays | Manager | Fetch the payment, review, confirm the settlement |

## Creating an order

1. **Orders → Create order** (or **Bulk order entry** for a stack of single-item orders).
2. Enter the customer and delivery details. The phone number identifies the customer across both stores.
3. **Add product** opens the catalog picker: search by name or SKU, filter by category, choose the attribute values
   (colour, size). The picker only lets you add an existing variant, shows its availability, and refuses a variant
   already in the order.
4. Adjust quantity, unit price and line discount if needed. Totals are recomputed live.
5. Save. Stock is **reserved immediately** — an order you cannot fulfil should be cancelled rather than edited later.

Notes:

- Availability shown in the picker is the active store's sellable stock. If the item exists in the other store, use
  **Inventory → Store transfers** to move it first.
- The COD amount defaults to the order total. Change it if the customer pays a deposit.

## Confirming and booking

An order is created as **Pending** or **Confirmed** depending on the default setting. Only confirmed orders can be
booked with the courier.

1. On the order list, select confirmed orders (or open one order).
2. **Send to courier** opens a review step listing exactly what will be booked — check the address, phone and COD.
3. Confirm. Each order gets a consignment id and tracking code, and moves to **Ready to dispatch**.
4. If the provider refuses a booking the order keeps its reservation; the attempt and the provider message are stored
   on the order, and you can retry.

**Booking does not move stock.** Stock moves only when you confirm dispatch.

## Dispatch (physical handover)

When the parcel leaves the shop:

1. Open the order (or the order list row) and press **Confirm dispatch**.
2. Reserved units are moved to *courier custody* in one transaction; the order becomes **Dispatched**.

Partial dispatch is not supported — hand over the whole parcel or don't confirm. If part of an order cannot be
shipped, cancel that order and create a new one for what is actually going out.

## Tracking

Tracking status is owned by the courier and is read-only here.

- The order screen shows the latest provider status and the recent event timeline.
- **Refresh status** fetches the provider status immediately (safe to press repeatedly; responses are cached by the
  provider for ~60 s).
- The cron job refreshes stale bookings in the background (`/api/cron/tracking-sync`, see deployment docs).
- Nobody can type a courier status by hand. If a provider status looks wrong, refresh first, then contact the courier.

## Delivery outcomes

After the courier reports back, record what actually happened per line:

- **Delivered** — customer received the units.
- **Returned** — units came back to the shop (requires physical receipt and inspection before becoming sellable).
- **Returning** — the courier has them and they are on the way back.

You cannot record more than was dispatched, and the totals across delivered + returned + returning can never exceed
the dispatched quantity. An order can end up **Partially delivered**, which is a normal end state.

## Returns and inspection

Returns live under **Orders → Returns** — never in a separate menu.

1. **Create a return** — pick a dispatched order, choose *courier return* (units the courier is bringing back) or
   *customer return* (units the customer already received), enter quantities per line and a reason.
2. **Mark physically received** once the parcel is in your hands. Courier returns stay in *returns awaiting receipt*
   until this step; they are not sellable before it. Enter the provider's return status if you have it.
3. **Inspect** each line: accepted (sellable) + rejected (damaged) must equal the returned quantity. Accepted units
   return to stock; rejected units stay out of availability. Inspection is locked once saved.

## Exchanges

**Orders → Exchanges** creates a linked replacement order from a delivered order. The original order is never
rewritten — you can always see both. Price differences are stored on the exchange. Mark the exchange fulfilled when
the replacement is handed over.

## Purchases and receiving

1. **Purchases → New purchase**: choose supplier, date, add each variant with quantity and unit cost, and add
   additional costs (freight, duty, clearing) — allocated by value, by quantity, equally or directly to a line.
2. Save as draft, check the landed-cost preview, then **Confirm purchase** (locks the lines).
3. **Receive stock** in full or partially. Each receipt records quantities, discrepancy notes and the landed unit cost
   at the moment of receipt, and updates the business-wide weighted average cost.
4. Receiving cannot exceed the ordered quantity. Short shipments stay outstanding for a later receipt.

Suppliers are managed under **Purchasing → Suppliers**.

## Store transfers

**Inventory → Store transfers**: create a transfer with one or more lines, dispatch it (units leave the source's
on-hand into in-transit), then receive it at the destination (in-transit becomes on-hand there). While in transit the
units are unavailable at both stores.

## Adjustments

**Inventory → Adjustments** records counted differences — damage, theft, corrections — with a reason. Every adjustment
writes an inventory movement and an audit entry. Never edit stock by SQL.

## Courier settlements

Settlements live in **Payments**, not in Orders.

1. Get the payment id from the Steadfast merchant panel (e.g. `SFC-88213`).
2. **Payments → Fetch payment**. The raw response is snapshotted and hashed, then parsed into one line per invoice.
3. Review. Matched lines link to their orders automatically. A line that needs a decision is either **matched** by
   hand (choose the order, which is audited) or **excluded** so it settles no order — a courier fee line, a duplicate
   payment, or a payment for an order that never reached the shop. Confirmation is blocked while any line is still
   unmatched.
   Lines that conflict are never confirmed by accident: a negative net payable, or an order that was already settled
   inside a *different* payment batch, is flagged and skipped unless someone matches it on purpose.
4. **Confirm settlement**. One transaction writes the allocations and updates each order's newest settlement summary
   (collected, courier charge, return charge, other deductions, net payable).
5. Refetching the same payment later is safe: a new snapshot is stored, already-allocated lines are not allocated
   twice, and earlier settlements stay visible in **Payments → History** and on each order.

Never confirm a batch whose totals you have not reconciled with the courier's statement.

## Reports

**Reports** offers sales (by day, channel, variant, store), orders, inventory balances, movements, courier outcomes,
unsettled orders, settlements, purchases, returns and the customer book. Each has CSV and Excel export for the
selected date range. Store scope is the active store; a manager with `reports.view` can switch to *Both stores*.

Reports are operational only — there is no profit & loss, ledger, balance sheet or payroll.

## Users, roles and audit

- **Administration → Users**: create users, assign roles and stores, reset passwords (or generate a one-time link).
  New users must change the password at first sign-in.
- **Roles**: edit permissions per role. Admin always has everything; changes are audited.
- **Employees**: operating roster with optional store and login link (no payroll data).
- **Audit history**: who changed what, when. Inventory, order, purchase, settlement and permission changes are always
  recorded.

## Troubleshooting

| Symptom | Likely cause | Action |
| --- | --- | --- |
| "Not enough stock" on an order | Another order holds the reservation | Check inventory, cancel or adjust; move stock from the other store if needed |
| Booking fails with a provider message | Provider validation (address, phone, duplicate invoice) | Fix the order data and retry; attempts are stored on the order |
| Order stuck in Ready to dispatch | Dispatch not confirmed | Confirm dispatch after physical handover |
| Return not increasing stock | Not yet physically received or inspected | Receive, then inspect the lines |
| Cannot confirm a settlement | Unmatched lines | Match each line to an order, or exclude lines that settle nothing |
| Line flagged "already settled in payment …" | The courier repeated an order in a second batch | Check the courier statement, then match it manually only if the order really was paid twice |
| Tracking not updating | Cron not configured, or provider cache | Press Refresh; check `/api/cron/tracking-sync` and its secret |
| Login fails repeatedly | Account locked after failed attempts, or inactive user | Wait for the lock to expire or reset the password from Users |
