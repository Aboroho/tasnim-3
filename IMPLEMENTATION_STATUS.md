# Implementation Status — UI and Workflow Refinement

**Updated:** 2026-12-07

## Completed in this change

- Inventory is product-paginated and presents base product rows with expandable, store-scoped variant balances. Variant SKU, attributes, variant image, on-hand, reserved, available, custody, in-transit, returning, damaged, and stock value remain attached to each variant. A compact card presentation is provided on mobile.
- Purchase variant selectors require base product selection before showing its variants; selected purchase lines are grouped visually, and purchase details show product headings with distinct variant lines. Purchase/receipt persistence and partial receiving remain variant-based.
- Transfer variant selectors require base product selection before showing its variants; creation lines and transfer details group variant lines beneath the base product. Transfer inventory operations remain variant-level.
- Existing product picker remains base-product-first. Bulk-order and stock-adjustment variant selection uses product-grouped variant choices. Order details and expanded order rows now group variant lines under the base product.
- Order List supports current-page selection and bulk `Confirmed` / `Cancelled` actions. The confirmation modal summarizes selected count, each current status group, target, and consequences. Server actions enforce status-change or cancellation permission and active-store scope, process orders independently, use the existing transactional status workflows, preserve reservation/courier/delivery rules, and return per-order outcomes. Dispatch and delivery are deliberately not bulk targets.
- Confirmation and cancellation status changes are guarded against stale status writes; successful changes continue to produce status history and audit events through the existing services.
- Shared `.data-table`, `.field-label`, `.input`, and `.input-sm` styling now provide common table rhythm, numeric alignment helpers, accessible focus/disabled/error states, and consistent mixed form-control sizing.

## Data and schema

No database schema or migration changes. Inventory balances, purchase lines, transfer lines, order lines, and movement records remain variant-specific. No historical data is rewritten.

## Verification

- `corepack pnpm lint`: passed.
- Full `corepack pnpm test`: not clean in this sandbox. 31 tests passed; one seed test failed and five test files failed to run because Prisma-generated client/enums are missing (the seed test also fails before it can reach its expected database guard because that generated client is absent).
- `corepack pnpm typecheck`: blocked by the missing generated Prisma client and enums; the command reports cascading implicit-any/type errors as a result.
- `corepack pnpm install --frozen-lockfile` installed dependencies but postinstall `prisma generate` could not download the Prisma schema engine from `binaries.prisma.sh` (network TLS failure). Build therefore remains unverified until Prisma generation is available.
- No database-backed workflow or browser/mobile integration tests were run.
