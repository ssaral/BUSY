# Non-negotiable rules

These rules protect the correctness of people's books. Breaking one is a bug even if all tests pass. If a task seems to require breaking one, **stop and ask the human**; do not work around it.

## Money and numbers

- **R1. No floating point for money or quantities.** Money is integer paise (`Paise` in `packages/core/src/money.ts`). Quantities and rates use fixed-scale integer types. Never use `parseFloat`, `toFixed` for calculation, or `number` arithmetic on rupees. Rounding happens only through the helpers in `money.ts`.

## Accounting

- **R2. Every voucher balances.** Total debits equal total credits, checked by `checkBalanced` in `packages/core` before posting, and again by the database before commit.
- **R3. Business logic lives only in `packages/core`.** The API, apps and integrations never compute tax, balances, stock or valuation themselves. They call the engine.
- **R4. Posted vouchers are immutable.** An alteration creates a new version that supersedes the old one; the old version stays stored and readable. Cancellation is a status change, not a deletion. No `UPDATE` or `DELETE` of posted rows, ever. See `decisions/0004`.
- **R5. Stock is derived, never stored as an editable number.** Stock balances are computed from stock movements. Summary tables are allowed for speed but must be rebuildable from movements.
- **R6. Accounts and stock come from the same source.** Item lines on a voucher generate its ledger lines, so the accounting and inventory effect of a voucher cannot disagree.
- **R7. Orders never touch accounts or stock.** Sales and purchase orders only become accounting or stock entries when converted to a delivery note, receipt note or invoice.

## Identity, audit and sync

- **R8. IDs are UUIDv7, created where the record is born** (on the device or the server), never by a database sequence. See `decisions/0003`.
- **R9. Every change is audited** with who, which device, when, and before/after. The audit trail cannot be disabled by any setting or role.
- **R10. The server is the source of truth.** A record created on a device is provisional until the server accepts it.
- **R11. Voucher numbers are unique** per company, voucher series and financial year. Each device has its own series prefix. A cancelled number is never reused. See `decisions/0006`.

## Security and privacy

- **R12. Tenant isolation everywhere.** Every tenant table has a tenant ID and row-level security. Never run a query without tenant context.
- **R13. No real customer data and no secrets in git.** Only anonymized fixtures (see `fixtures/README.md`). Secrets come from environment variables or a secrets manager.
- **R14. Hosting and personal data stay in India,** following the DPDP Act. Collect location or contacts only with explicit consent.

## Correctness of rules we don't own

- **R15. Every tax or legal rule cites its source.** GST, e-invoice, e-way bill and MCA rules go in `docs/compliance/gst.md` with the official source and the date checked. If a rule is unclear or the source can't be found, mark it `NEEDS CA REVIEW` and ask; never guess.

## Code

- **R16. `packages/core` is pure.** No I/O, no network, no file system, no `Date.now()`, no `Math.random()`, no environment variables. Time and IDs are passed in through `Clock` and `IdGenerator` interfaces. This is what lets the same engine run on the server, desktop and phone and always agree.
- **R17. Dates.** Voucher dates are date-only values (no time, no time zone). Timestamps are stored in UTC and shown in Asia/Kolkata. The financial year runs 1 April to 31 March.
