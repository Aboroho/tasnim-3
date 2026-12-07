# Architecture

## One application

Everything ships as a single Next.js App Router project. Server components render data, server actions perform
writes, route handlers cover the few HTTP endpoints that must exist (webhooks, cron, files, exports, health). There is
no separate API layer, no second service and no message broker.

```
Browser ──HTML/RSC──► Next.js server ──Prisma──► MySQL 8
   │                       │
   └─form POST (action)────┘
        ▲
        └── Steadfast webhook ──► /api/webhooks/steadfast
            cron ───────────────► /api/cron/tracking-sync
```

## Layers

| Layer | Location | Responsibility |
| --- | --- | --- |
| Auth/context | `src/server/auth` | Session cookie, user+roles+permissions resolution, active-store resolution, guards |
| Actions | `src/server/actions` | Parse and validate input (Zod), call a service, `revalidatePath`, return `ActionState` |
| Services | `src/server/services` | Transactions, invariants, audit records — the only place that writes business data |
| Integrations | `src/server/integrations/steadfast` | HTTP client, response normalisation; no business logic |
| Jobs | `src/server/jobs` | Cron-driven tracking sync guarded by a database lock |
| Pure helpers | `src/lib` | Money, SKU/variants, allocation, pagination, permissions, XLSX writer |
| UI | `src/app`, `src/components`, `src/features` | Server-rendered pages, small client components for interaction |

## Authorization

`getAuthContext()` (cached per request) resolves the session row, the user's roles and their permission keys, and the
stores the user may access. The active store is read from the `store` cookie and must be one of the user's stores.
If a user has exactly one store it is selected implicitly.

- Pages call `requireStoreContext("permission.key")`; unauthorized users are redirected or rejected.
- Server actions call `requireActionActor("permission.key", { storeScoped: true })`, which re-authenticates and
  re-resolves the store — submitted store ids are never trusted.
- Route handlers authenticate themselves (`assertPermission`, `getAuthContext`, or the cron/webhook secret).
- Navigation is filtered for convenience only. Hiding a button is never the authorization boundary.

The Admin role always holds every permission and cannot be edited. Other roles are editable per permission.

## Inventory model

`InventoryBalance` holds one row per (store, variant) with: `onHand`, `reserved`, `courierCustody`,
`transferInTransit`, `returnInProgress`, `damaged`.

```
available = onHand − reserved
```

On-hand represents sellable stock still at the store. Courier custody, in-transit, return-in-progress and damaged
are separate buckets; subtracting them again would double-count units already removed from on-hand.

Lifecycle of a unit:

| Event | onHand | reserved | custody | inTransit | returnInProgress |
| --- | --- | --- | --- | --- | --- |
| Order created / confirmed | — | +qty | — | — | — |
| Order cancelled | — | −qty | — | — | — |
| Confirm dispatch | −qty | −qty | +qty | — | — |
| Delivery recorded (delivered) | — | — | −qty | — | — |
| Delivery recorded (return coming) | — | — | −qty | — | +qty |
| Physical return received | — | — | — | — | — (awaits inspection) |
| Inspection accepted/rejected | +accepted | — | — | — | −qty (rejected → damaged) |
| Transfer dispatched | −qty | — | — | +qty (source) | — |
| Transfer received | +qty (destination) | — | — | −qty | — |
| Adjustment | ±qty | — | — | — | — |

Every movement is written to `InventoryMovement` with deltas and the resulting balances, so any number can be traced
back to the events that produced it. Availability is checked and decremented inside the same transaction that creates
the reservation, so concurrent orders cannot oversell.

Reservations are deliberate: an unpaid online order keeps stock reserved until someone cancels it. There is no
automatic expiry, by design.

## Money and costing

- Money columns are `DECIMAL(14,2)`; unit costs and WAC are `DECIMAL(18,4)`.
- `src/lib/money.ts` wraps `Prisma.Decimal`: `D()`, `money()` (2dp), `cost()` (4dp), `allocateProportionally()`
  (largest-remainder split that always sums to the total), `weightedAverageCost()`.
- Landed cost: goods value + additional costs allocated by value, quantity, equally, or directly to named lines.
  Allocation is stored per cost (`PurchaseCostAllocation`) so a purchase can be re-explained later.
- Receiving moves `avgCost` per variant using quantity-weighted averaging across the whole business (both stores),
  because imported stock is costed once for the business even when split across stores.

## Orders and courier

`Order.status` (internal) is the operational truth: `PENDING → CONFIRMED → READY_TO_DISPATCH → DISPATCHED →
(PARTIALLY_DELIVERED | DELIVERED | RETURN_IN_PROGRESS | PARTIALLY_RETURNED | RETURNED)` with `CANCELLED` reachable
before dispatch. `Booking` holds the provider view and is strictly read-only for users.

Booking is idempotent: the invoice (order number) is the provider's unique key, so retries after a timeout are safe;
each attempt is stored in `CourierBookingAttempt` with the request/response. Booking success moves the order to
`READY_TO_DISPATCH` and does **not** touch stock. `Confirm dispatch` is the only action that moves units to
`courierCustody`, and it is refused when the order has no consignment.

Tracking: manual refresh per booking, plus `/api/cron/tracking-sync` which runs under a `JobLock` (300 s TTL), respects
`courier.tracking_sync_interval_minutes` and `_batch_size` settings, and stops polling final statuses.

Webhooks: `/api/webhooks/steadfast` verifies `Authorization: Bearer <token>` and, when present, an HMAC-SHA256
`X-Signature` of the raw body. Events are stored with an idempotency key (header or body hash) and ignored when older
than the booking's last status time. Providers retry 5xx; duplicates are answered `200`.

## Settlements

1. **Fetch** `GET /payments/{id}` → raw body, status and hash are stored as `PaymentSnapshot` before parsing.
2. **Normalize** → `PaymentSettlementLine` per invoice with collected, courier charge, return charge, other deduction,
   net payable (derived when the provider omits it).
3. **Match** automatically by invoice then consignment (latest unallocated dispatched order in a dispatched state),
   flagging `DUPLICATE` / `CONFLICT`; leftovers stay `UNMATCHED`.
4. **Review** — a payment cannot be confirmed while any line is `UNMATCHED`.
5. **Confirm** — a single transaction writes `PaymentSettlementAllocation` rows and updates each order's newest
   settlement columns. Earlier allocations are never deleted; corrections are recorded separately.

Refetching an existing payment appends snapshots and re-matches lines, but never allocates twice.

## Why no queue or worker

The workload is small and bursty (a few hundred orders a day). Booking runs inline with a 25 s timeout and a stored
attempt log; tracking runs on cron with a database lease. This keeps hosting compatible with a shared Node.js account
(single process, no Redis, no background daemons) at the cost of a slightly longer booking response — an acceptable
trade for operational simplicity.

## Files

Uploads are stored outside the web root (`UPLOAD_DIR`), recorded in `FileAttachment` with a SHA-256 checksum, and
served only to authenticated users through `/api/files/[id]` with a path-traversal guard. Product images can reference
either an external URL or an uploaded file.
