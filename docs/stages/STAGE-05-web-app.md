# Stage 5: Office web app

**Goal:** the office user interface, fast enough that a Tally-trained accountant enters vouchers at their normal speed, and complete enough that a pilot distributor can run a full day's work in it. This reaches **Milestone M2, online pilot**.

**Read first:** `docs/VISION.md` ("what we must be as good as Tally at"), `docs/DOMAIN.md`, `.claude/rules/frontend.md`.

## Scope

**In:** `apps/web`, `packages/ui`, all office screens working online against the Stage 4 API.

**Out:** offline mode (Stage 7 wraps this UI), mobile (Stage 8), GST government APIs (Stage 9).

## Checklist

- [ ] **S5.01** ADR: UI stack (proposed React + Vite + TanStack Router and Query) and component approach
- [ ] **S5.02** App shell: login, organisation and company selection, financial year selection, top-level navigation (Gateway-style menu that works entirely by keyboard)
- [ ] **S5.03** Keyboard system: documented shortcut map in `docs/ux/shortcuts.md` (follow Tally conventions where sensible so users feel at home, for example function keys for voucher types), Enter moves to the next field, Esc goes back, create a missing master inline from any lookup without leaving the voucher
- [ ] **S5.04** Shared components in `packages/ui`: amount input (Indian grouping), quantity input, date input (accepts `11-12`, `11/12/26` and similar), searchable lookup with aliases, voucher line grid
- [ ] **S5.05** Masters screens: ledgers (with party GST details), groups, stock items, units, godowns, batches, price levels
- [ ] **S5.06** Voucher entry: Sales and Purchase with item lines, godown and batch allocation, automatic GST, round-off; Receipt, Payment, Journal, Contra; Credit and Debit Notes; Sales and Purchase Orders; Stock Journal
- [ ] **S5.07** Reports: day book, ledger, trial balance, P&L, balance sheet, stock summary, godown-wise, batch/expiry, outstanding and ageing, pending orders; drill down from any total to the vouchers behind it; export to Excel and PDF
- [ ] **S5.08** Printing: GST tax invoice template (all mandatory fields; see `compliance/gst.md`), delivery challan, receipt; company logo; PDF download
- [ ] **S5.09** Users and roles screen for the Owner
- [ ] **S5.10** Tally screens: upload a Tally XML export to import masters/vouchers; download our data as Tally XML (uses Stage 3)
- [ ] **S5.11** Performance: voucher entry screen responds instantly (under 100 ms per keystroke); lists of 100,000 vouchers scroll smoothly
- [ ] **S5.12** (human) Usability session: a pilot's accountant enters a day of real vouchers while you watch; record findings in `docs/ux/usability-notes.md` and fix the top issues
- [ ] **S5.13** (human) Online pilot: one distributor uses the web app alongside Tally for at least a week

## Exit criteria

- S5.12 and S5.13 done; the accountant agrees data entry is "as fast as Tally" or close.
- Every report reachable from the keyboard alone.
