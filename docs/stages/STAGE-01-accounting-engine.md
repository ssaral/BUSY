# Stage 1: Accounting engine

**Goal:** a pure TypeScript double-entry accounting engine in `packages/core` that can hold a distributor's chart of accounts, accept every standard voucher type, compute GST, track bill-wise outstanding, and produce correct financial reports.

**Read first:** `docs/RULES.md`, `docs/DOMAIN.md`, `docs/decisions/0002-money-as-integer-paise.md`, `docs/decisions/0004-immutable-posted-vouchers.md`, `docs/decisions/0007-pure-core-engine.md`, `docs/compliance/gst.md`.

## Scope

**In:** value types (money, quantity, rate, dates, IDs), account groups and ledgers, accounting vouchers, voucher lifecycle, GST calculation, bill-wise tracking, number series, financial reports, property tests.

**Out:** anything with I/O (database, network, files, clock reads, random numbers without injection), inventory (Stage 2), UI, government APIs.

## Checklist

### Value types

- [x] **S1.01** Money as integer paise: parse, format with Indian grouping, add/subtract, rounding, allocation _(seeded in Stage 0; extend as needed)_
- [x] **S1.02** Quantity (fixed scale, 3 decimals) and Rate types; `amount = quantity x rate` rounded to paise via BigInt; discount percentage helpers
- [x] **S1.03** IDs: UUIDv7 generator behind an injectable interface; `Clock` interface for "now" so tests are deterministic
- [x] **S1.04** Dates: date-only type (no time zones), Indian financial year (1 April to 31 March), FY labels like `2026-27` and short form `26-27`, period helpers (month, quarter, FY)

### Masters

- [x] **S1.05** Account groups: the default group tree, mirroring TallyPrime's predefined groups one-to-one so Tally mapping is trivial (15 primary groups and their standard sub-groups; verify the exact list against TallyPrime). Each group has a nature: Assets, Liabilities, Income, Expenses; and whether it affects gross profit
- [x] **S1.06** Ledgers: name, alias, group, opening balance with side, bill-wise flag, credit period and limit; party details (GSTIN with checksum validation, state code, registration type: regular, composition, unregistered, consumer; address; PAN); tax ledgers (CGST, SGST/UTGST, IGST, cess, round-off)
- [x] **S1.07** Company settings: legal name, GSTIN, state, FY start, books-beginning date, base currency INR, feature flags (bill-wise, multiple godowns, batches)

### Vouchers

- [x] **S1.08** Voucher types: Sales, Purchase, Receipt, Payment, Journal, Contra, Credit Note, Debit Note, each with its validation rules (for example, Contra only between cash and bank ledgers; Receipt has a cash/bank debit)
- [x] **S1.09** Voucher model and validation: header (type, number, date, party, narration, reference), ledger lines; uses `checkBalanced` _(seeded)_ plus type-specific rules; returns all errors, not the first
- [x] **S1.10** Voucher lifecycle: `draft -> provisional -> posted -> cancelled`. Alteration creates a new version that supersedes the old; the old version stays readable. Cancellation keeps the number. Pure functions that return new values, never mutate
- [x] **S1.11** Number series: per voucher type, per device prefix, per FY, consecutive, with the GST length limit (16 characters for tax invoices; verify in `compliance/gst.md`). Pure: takes last-used number, returns next
- [x] **S1.12** GST calculation: place of supply (intra-state = CGST + SGST/UTGST, inter-state = IGST), rate per line in basis points, tax computed per line, invoice round-off to the nearest rupee posted to a round-off ledger, reverse charge flag, exempt/nil/non-GST supplies, unregistered buyers. **Every rounding and threshold rule must cite its source in `compliance/gst.md`.**
- [x] **S1.13** Bill-wise outstanding: allocation types New Ref, Agst Ref, Advance, On Account; due date from credit period; party outstanding and ageing buckets (0-30, 31-60, 61-90, 90+ days, configurable)

### Reports (pure functions over posted vouchers)

- [x] **S1.14** Ledger statement (with opening, running and closing balance) and day book
- [x] **S1.15** Trial balance (group-wise and ledger-wise, with drill-down data)
- [x] **S1.16** Profit and loss and balance sheet; closing stock value is an input for now (Stage 2 computes it)
- [x] **S1.17** Cash book and bank book

### Proof

- [x] **S1.18** Property tests: for thousands of random valid voucher sets, the trial balance always balances; altering then reverting a voucher leaves reports unchanged; cancelling a voucher removes exactly its effect
- [x] **S1.19a** A hand-built "sample distributor" fixture (one month: capital, purchases, sales with GST, receipts, payments, expenses) with expected reports written out by hand (`fixtures/sample-distributor/README.md`)
- [ ] **S1.19b** (human) The CA checks the sample distributor's hand-worked reports
- [ ] **S1.20** (human) CA reviews the GST calculation examples and the sample distributor's reports

## Exit criteria

- All checklist items done; `packages/core` has no imports of I/O modules (enforced by `"types": []` and code review).
- Property tests run at least 1,000 cases each in CI.
- The CA has signed off on S1.19 (recorded in `STATUS.md`).

## Notes

- Keep the engine **data in, data out**: functions take plain objects and return plain objects. No classes with hidden state.
- Model lines as side + positive amount (see `voucher-balance.ts`). Signed conventions belong to integration code.
- Do not add inventory fields to vouchers yet; Stage 2 extends the voucher model with item lines.
