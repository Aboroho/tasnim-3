# Tasnim — retail & import management

A single Next.js (App Router) application that replaces the spreadsheet workflow for a Bangladeshi retailer that
imports women's shoes and bags from China. One codebase, one deployment, one MySQL database.

The app covers: two stores with independent stock, a shared catalog and customer book, orders (including courier
booking, dispatch, delivery outcomes, returns, exchanges), purchases with landed-cost allocation, courier
settlements, reports with CSV/Excel export, and administration.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 (App Router), React 19 server components first |
| Language | TypeScript (strict), Zod for every server boundary |
| Data | MySQL 8+ / MariaDB 10.6+ via Prisma 7 (`@prisma/adapter-mariadb`), money as `DECIMAL` + `Prisma.Decimal` |
| UI | Tailwind CSS v4, small local component set, native forms, minimal client JS |
| Tests | Vitest (pure domain logic, courier normalization, webhook auth, exports, migration checks) |
| Runtime | Node.js 20.19+ |

There is no separate backend, no microservice, no Redis, no WebSocket and no worker process. Everything runs inside the
Next.js server. Scheduled work is a protected HTTP endpoint driven by cron.

## Getting started

```bash
cp .env.example .env          # fill DATABASE_URL, APP_SECRET, integration secrets
pnpm install
pnpm db:deploy                # apply prisma/migrations to the database
pnpm db:seed                  # stores, roles/permissions, admin user, channels, attributes
pnpm dev                      # http://localhost:3000
```

First sign-in uses the seeded administrator (`admin@tasnim.local` / `Admin@12345` unless overridden with
`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`). The account is forced to change its password immediately.

`SEED_DEMO=true pnpm db:seed` additionally creates a few demo products with opening stock — useful for a local
walkthrough, never for production.

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` | `prisma generate` + production build |
| `pnpm start` | Start the built app |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint (Next config) |
| `pnpm test` | Vitest suite |
| `pnpm verify` | typecheck + lint + tests |
| `pnpm db:deploy` | Apply committed migrations (`prisma migrate deploy`) |
| `pnpm db:seed` | Idempotent seed |
| `pnpm migration:generate` | Regenerate `prisma/migrations/*_init/migration.sql` from the schema |
| `pnpm migration:verify` | Structural verification of the committed migration |

## Domain rules the code enforces

- **Two stores, one business.** Catalog, customers, suppliers and settlements are business-wide; stock, orders,
  purchases and transfers belong to a store. The active store comes from the session cookie only — never from form
  data or URLs. Every page, server action and route handler re-checks permission and store on the server.
- **Stock is never oversold.** Creating an order reserves units (`reserved`), availability is
  `onHand − reserved − courierCustody − transferInTransit − returnInProgress − damaged`, and negative availability is
  rejected inside the transaction. Cancelling releases the reservation. Reservations never expire automatically.
- **Stock moves only on physical events.** Courier booking moves nothing. `Confirm dispatch` moves units from
  `reserved` to `courierCustody`. Returns land in `returnInProgress` and only become sellable after inspection.
- **Partial delivery is allowed, partial dispatch is not.** An order is dispatched in full; its lines can then be
  delivered, returned or left pending in any combination, with per-line quantities that can never exceed what was
  dispatched.
- **Money is decimal.** All arithmetic uses `Prisma.Decimal`; landed cost is allocated by value, quantity or equally
  and rolled into a business-wide weighted average cost on receiving.
- **Courier state is read-only.** Steadfast statuses arrive through booking responses, manual refresh and webhooks;
  nobody can type a courier status by hand.
- **Settlements are append-only.** Fetch → snapshot (SHA-256) → normalize → match → review → confirm writes one
  allocation per order. The newest batch updates the order summary; every earlier batch stays in history.
- **Variants and SKUs are deterministic.** Attribute combinations generate variants with SKUs like `TS08-BLACK-36`;
  regenerating the same input produces the same SKUs, and existing SKUs never change when a label is edited.
- **Nothing is deleted.** Products archive; orders keep their line snapshots; audit records actions.

## Project layout

```
prisma/
  schema.prisma              data model (65 models, 23 enums)
  migrations/                committed MySQL migration + lock file
  seed.ts                    idempotent seed
scripts/                     migration generator + structural verifier
src/
  app/
    (app)/                   authenticated shell: dashboard, products, inventory, orders, purchases,
                             customers, payments, reports, settings, employees, suppliers
    api/                     webhooks, cron, file upload/read, health, report export
    login|select-store|change-password|reset-password
  components/                UI primitives, layout shell, form helpers
  features/                  client-side feature components (order picker, forms, tables)
  lib/                       pure helpers: money, SKU, variants, allocation, pagination, permissions, xlsx
  schemas/                   shared Zod schemas
  server/
    auth/                    session, context resolution, guards
    services/                domain services (orders, inventory, catalog, purchases, returns, payments, courier…)
    actions/                 server actions (validation → service → revalidate)
    integrations/steadfast/  provider client + response mapper
    jobs/                    tracking-sync job with a database lock
    reports/                 report datasets + exports
tests/                       Vitest suites
docs/                        deployment, verification, architecture, operations
```

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — layers, invariants, why there is no queue, data-model notes.
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — day-to-day flows and the courier/settlement SOP.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Hostinger shared-hosting deployment, cron, webhooks, backups.
- [`docs/VERIFICATION.md`](docs/VERIFICATION.md) — what has and has not been verified here, plus the external MySQL
  procedure to run before going live.

## Verified in this environment

- `pnpm typecheck`, `pnpm lint`, `pnpm test` (44 tests) and `pnpm build` pass.
- `pnpm migration:verify` checks the committed migration structurally (tables, keys, foreign keys, identifier limits,
  schema parity).

## Not verified in this environment

- The migration has **not** been executed against a real MySQL server, and the seed has **not** been run against one.
  This sandbox has no MySQL and no outbound access to `binaries.prisma.sh`, so `prisma migrate dev/diff` cannot run
  either. `docs/VERIFICATION.md` describes the external procedure that must be completed on a real database.
- The Steadfast integration has **not** been exercised against the live API (no sandbox credentials). Request shapes
  follow the published merchant API documentation; the mapper and webhook verification are unit tested.
- Cron scheduling and webhook delivery depend on the hosting account and must be configured there.
