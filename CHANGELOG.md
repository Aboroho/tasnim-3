# Changelog

## 2026-12-07 — UI and workflow refinement

- Changed inventory overview to product-first expandable rows and mobile cards while retaining individual variant balances and store-specific quantities.
- Grouped variant selection and purchase/transfer line presentation under base products; purchase and transfer details now show product headings above exact variant lines.
- Applied product grouping to order detail/expanded rows and inventory reports; preserved variant-level lines and stock facts.
- Standardized shared table and form-control styling for consistent alignment, sizing, spacing, and control states.
- Added current-page order selection and confirmed/cancelled bulk status workflows with server-side permission, active-store, transition, reservation, and courier validation; per-order result reporting; existing history and audit writes.
- Hardened confirmation/cancellation against stale status changes.
- No database changes or migrations.
- Verification: lint passed. Prisma generation could not download the schema engine in the sandbox, preventing a complete typecheck, build, and test run; see `IMPLEMENTATION_STATUS.md` and `HANDOFF.md`.
