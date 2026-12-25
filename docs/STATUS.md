# Status

> Agents: read this first in every session, and update it at the end of every task (the `/finish-task` skill does this). Keep the log short: newest entry at the top, one entry per session or task, five lines at most.

## Now

- **Current stage:** Stage 5, office web app (`docs/stages/STAGE-05-web-app.md`). Everything an agent can do in Stages 1 to 5 is built. What is left there waits for people: the CA (Stages 1 and 2), real Tally files (Stage 3), hosting (Stage 4), an accountant's session and the pilot (Stage 5). Read `docs/reviews/2026-12-24-build-session.md`
- **Next task:** for the owner: read the build report, then S5.12 (an accountant's session). For an agent: move imports and heavy reports to worker threads before the pilot (S5.13)
- **Milestone in progress:** M1, engine proven
- **Git mode:** local branches merged into `main`, then pushed to `https://github.com/ssaral/BUSY` (public). The owner approved this on 2026-12-24. Switch to `PR` mode once `main` is protected (S0.08).
- **Handoff:** packaged 2026-12-24. If `S0.14` is not ticked, the first session on a new machine must follow `HANDOFF.md` section 5.

## Blocked or waiting on a human

| Item           | Waiting for                                                                 | Blocks               |
| -------------- | --------------------------------------------------------------------------- | -------------------- |
| S0.08          | Owner: protect `main` on GitHub (S0.07, the first push, was done 2026-12-24) | Nothing yet          |
| S0.09, S0.10   | Owner: confirm the public repository and choose a license; choose a product name | Nothing yet     |
| S0.11          | Owner: find a CA reviewer                                                   | Stage 1 exit (S1.19b, S1.20) |
| S0.12, S3.02   | Owner: anonymized Tally exports from a pilot distributor                    | Stage 3              |

## Sign-offs

Record CA reviews, pilot results and real-installation tests here with the date.

| Date | What | By  | Notes |
| ---- | ---- | --- | ----- |
|      |      |     |       |

## Log

### 2026-12-25 Findings of two independent reviews fixed [S4.05, S4.06, S4.10, S5.06]

- Accounting: 12 problems found, all fixed. Security: 12 found, fixed except three limits listed in the report.
- Each fix has a test, and the new tests were run against the old code to see them fail.
- Checks that depend on other records now take turns (ADR 0016), tried at the same moment on a real PostgreSQL server.
- Pushing to a `try/` branch now runs CI before merging.
- The owner's report is `docs/reviews/2026-12-24-build-session.md`.

### 2026-12-25 Try it on your own computer

- `pnpm demo` starts the API and web app on your own computer with two months of made-up trade, in memory. Nothing to install, and everything is gone when it stops.
- It was not started on the build server, because nothing may be hosted there. A test builds the same demo and checks that its books balance.
- The README and `docs/runbooks/database.md` say how to run it, with or without a real database.

### 2026-12-25 What a real browser showed

- The built app was driven by keyboard in a headless browser kept outside the project: enter and save an invoice, download its PDF and an Excel report, open the main screens, in light and dark. No page errors. This replaces the "not checked in a browser" note below. Other browsers and real printers are still unchecked.
- Fixed: receivables, payables, ageing and expiry counted days to the end of the financial year, not to today.
- Fixed: new items start with the unit Pcs, long lists fit the window, and the web tests no longer depend on the date they run.

### 2026-12-25 Security review of the API

- Fixed: behind a proxy, a visitor could invent an address and so get around the limit on sign-ins. `TRUST_PROXY` is now `PROXY_COUNT`.
- Fixed: a 60 MB Tally upload was read before checking that the sender was signed in and allowed to import.
- Both have tests. Checked and found in order: tenant isolation, roles on every route, last owner, XML entities, cookies, repeated requests, error messages.

### 2026-12-25 The office web app [S5.02, S5.03, S5.05, S5.06, S5.07, S5.08, S5.09, S5.10, S5.11]

- Every office screen works against the real API: sign-in, companies, masters, all 14 kinds of voucher, 20+ reports with drill-down, Excel and PDF, invoice printing, people, Tally import and export, and the audit trail.
- Tests drive the whole app by keyboard with the real API and database in one process. One test alters every kind of document without changing anything and checks that nothing changed.
- Measured in the tests: a key press in a 40 line invoice takes under 50 ms, and a 100,000 row list draws only the rows on screen.
- NOT checked: no browser is installed here, so nobody has looked at the screens in a real one yet. Please do that first.
- The items share one branch because the screens depend on each other.

### 2026-12-25 Shared screen parts [S5.01, S5.04]

- Forms move with Enter and save with Ctrl+A; amounts, quantities and dates are typed the short way; a missing ledger or item is made from inside the lookup.
- Tests found and fixed two faults before anything used them: Ctrl+A could save without the last key typed, and a dialog blocked its own Ctrl+A.
- The stack was decided in ADR 0013.

### 2026-12-24 What a printed invoice must say

- `packages/core/src/printed-document.ts` turns a saved document into everything the GST rules ask a tax invoice, bill of supply, credit or debit note, or delivery challan to show, and lists what is missing.
- The rules were read from the GST Council's own copy, which includes changes up to 1 June 2021. Later changes are not checked: GST-INV-02, 04 and 05 in `compliance/gst.md` need CA review.
- The API can now list orders and notes that are not yet billed, and keeps a logo and invoice footer per company.

### 2026-12-24 The API [S4.01, S4.06, S4.07, S4.08, S4.10, S4.11, S4.13]

- Sign-in with server sessions, invitations and five roles (ADR 0014). An invoice is sent as items only; the server works out GST and postings. Every write runs in one transaction and a repeated request is answered without posting twice.
- 51 API tests cover a month of work, permissions, tenant isolation, forged requests and Tally import and export, through the same typed client the apps use.
- Migration 0002 adds a right the API tests showed was missing. Tally import now joins masters that have the same name.
- With 100,000 vouchers the trial balance took 1.4 s and the stock summary 0.7 s on this busy machine. CI repeats this on PostgreSQL 17.
- S4.12 stays open: ADR 0015 (hosting) needs your approval, and the restore drill needs a server. `verify` in the database commands checks restored books.
- There is no "forgot password" screen until an SMS or email service is chosen; `reset-password.ts` does it by hand.

### 2026-12-24 Database [S4.02, S4.03, S4.04, S4.05, S4.09]

- Random names, all in one file. The database itself refuses edits to posted vouchers, unbalanced vouchers, repeated numbers and access across organisations.
- The audit trail is written by triggers, so no code path can skip it. 45 tests attack these rules directly as the application role.
- Not started on this server: `docker-compose.yml` is untested here. CI runs the tests on PostgreSQL 17.

### 2026-12-24 Tally export and client [S3.07, S3.08, S3.09, S3.11]

- The hand-worked stock month survives export and re-import with zero difference. Golden files catch any change in format.
- The HTTP client was tested with made-up replies only.

### 2026-12-24 Tally import and reconciliation [S3.04, S3.05, S3.06, S3.10]

- Masters, all voucher types, repeatable ids, and a report of every difference from Tally's own reports.
- Built from documentation and made-up files only: real exports (S3.02) must still prove it.

### 2026-12-24 XML helpers [S3.01]

- UTF-8 and UTF-16, Tally's control characters, and `.LIST` tags. Values stay as text, and document types are refused so entity attacks cannot work.

### 2026-12-24 Packages for Stages 3 to 5 [scaffold]

- Created integrations, db, api, ui and web with their libraries. ADRs 0011 (XML), 0012 (API and database) and 0013 (web UI).
- Tests use PGlite, which is PostgreSQL inside the test process, so nothing is hosted.

### 2026-12-24 Sample distributor's stock [S2.16]

- Purchases into two godowns, a transfer, a sale, both kinds of return and a count, worked out by hand. The engine matches to the paisa.

### 2026-12-24 Property tests for stock [S2.15]

- 1,000 random cases each: transfers net to zero, godowns add up to the item, no negative values, every paisa of cost accounted for.

### 2026-12-24 Gross profit [S2.14]

- Sales value less cost, with cost taken from the delivery note when goods left before the invoice.

### 2026-12-24 Stock reports [S2.13]

- Summary, godown-wise, batch and expiry, movement analysis, pending orders and reorder status.

### 2026-12-24 Stock valuation [S2.12]

- Moving average (default) and FIFO, valued per item across godowns; closing stock now feeds the P&L and balance sheet. ADR 0010 is proposed, please confirm.
- Tally may average by period; reconciliation in Stage 3 will show it.

### 2026-12-24 Orders [S2.11]

- Pending quantities, order status, and conversion to notes or invoices in full or in part.

### 2026-12-24 Price levels [S2.10]

- Dated price lists with quantity slabs; the party's level first, then the standard price.

### 2026-12-24 Negative stock [S2.09]

- Lists every place that went below zero, when, how far, and whether it still is.

### 2026-12-24 Stock movements [S2.08]

- All stock figures are sums of movements. An invoice made from a note does not move goods again.

### 2026-12-24 Stock vouchers [S2.07]

- Stock journal, physical stock, delivery and receipt notes. The lifecycle now works for any kind of document.

### 2026-12-24 Item lines and invoices [S2.06]

- `buildInvoice` turns items into party, sales or purchase, tax, freight and round-off lines; `verifyInvoice` rebuilds and compares, so accounts and stock cannot disagree (R6).
- CA review needed: reverse charge entries and composition purchases.

### 2026-12-24 Batches [S2.05]

- Batch numbers per item, expiry checks and first-expiry-first ordering.

### 2026-12-24 Godowns [S2.04]

- Nested godowns, one default, and a flag for stock held for others.

### 2026-12-24 Stock items [S2.03]

- Items with HSN, dated GST rates, alternate unit, prices, reorder levels, batch flags and opening stock.

### 2026-12-24 Stock groups and categories [S2.02]

- One tree helper serves stock groups, categories and godowns.

### 2026-12-24 Units of measure [S2.01]

- Simple and compound units with GST unit codes (GST-UQC-01, list needs checking).

### 2026-12-24 Sample distributor [S1.19a]

- One month of vouchers with trial balance, P&L, balance sheet and outstanding worked out by hand; the engine matches to the paisa.
- Split S1.19: S1.19b is the CA's check of those figures.

### 2026-12-24 Property tests for reports [S1.18]

- 1,000 random sets of valid vouchers each: trial balance and balance sheet always balance, alter-and-revert changes nothing, cancelling removes one voucher's effect.
- Found and fixed a real bug: a company starting its books mid-year showed the wrong opening stock in its first year.

### 2026-12-24 Cash book and bank book [S1.17]

- Daily receipts, payments and closing balances per cash and bank ledger.

### 2026-12-24 Profit and loss and balance sheet [S1.16]

- Gross and net profit, and a balance sheet that always balances. Closing stock is an input until Stage 2.

### 2026-12-24 Trial balance [S1.15]

- Group tree with ledgers. Profit of earlier years and any difference in opening balances appear as their own rows.

### 2026-12-24 Ledger statement and day book [S1.14]

- Running balances; income and expense ledgers restart each financial year. Cancelled vouchers stay in the day book.

### 2026-12-24 Bill-wise outstanding [S1.13]

- Open bills, due dates, ageing buckets, credit limit check and oldest-first matching.
- A property test proves a party's outstanding always equals its ledger balance.

### 2026-12-24 Number series [S1.11]

- Numbers like `D1/26-27/0001`, refused beyond 16 characters (GST-INV-01, needs CA review).

### 2026-12-24 Voucher lifecycle [S1.10]

- Altering or cancelling returns a new version; the number, type and financial year never change.
- Altering needs the version the user saw, so two people cannot overwrite each other.

### 2026-12-24 Vouchers [S1.08, S1.09]

- S1.08 and S1.09 share one branch because the type rules and the model are one validation.
- Journals refuse cash and bank ledgers, as Tally does by default.

### 2026-12-24 GST calculation [S1.12]

- CGST+SGST or IGST by place of supply, tax per line to the paisa, invoice rounded to the rupee, reverse charge, composition.
- Sources recorded in `compliance/gst.md`. CA review needed: per-line rounding (GST-TAX-03) and GST-TAX-04.

### 2026-12-24 Company settings [S1.07]

- Legal name, GSTIN, state, books-beginning date, feature flags and round-off setting.

### 2026-12-24 Ledgers [S1.06]

- Ledgers with party GST details, credit terms, opening balances and tax or round-off purposes; GSTIN checksum.
- CA review needed: state code list and UTGST flags (GST-ID-02).

### 2026-12-24 Account groups [S1.05]

- All 28 TallyPrime predefined groups, checked against Tally's help page, with natures and gross-profit flags.
- Engine tests now share one module cache, which makes them faster on network storage.

### 2026-12-24 Dates and financial year [S1.04]

- Date-only values, FY and quarter periods, and typed-date parsing (`11-12`, `11/12/26`).

### 2026-12-24 UUIDv7 IDs and Clock [S1.03]

- IDs from one generator always increase, even if the device clock goes backwards.

### 2026-12-24 Quantity and Rate types [S1.02]

- Quantity has 3 decimals, Rate has 4 decimals of a rupee; `lineAmount` multiplies exactly and rounds once to the paisa.
- Online CGST and IGST rules pages could not all be opened; tax rules stay marked for CA review.

### 2026-12-24 Engine design written [engine]

- Added `docs/ENGINE.md` and a review note for the owner in `docs/reviews/2026-12-24-build-session.md`.
- Scope agreed with the owner: Stages 1 to 5 first; desktop and mobile later.

### 2026-12-24 Handoff verified on the owner's server [S0.14]

- Linux x86_64, Node 24.24.0, pnpm 12.29.0. `scripts/setup.sh` passes and all 46 tests pass.
- Fixed: the system Node was 12.22.9, so Node 24 was installed with nvm in the home folder. Shell profiles were not changed: run `. ~/.nvm/nvm.sh` before using pnpm.
- The owner asked for the applications to be built in this session on best understanding, without GPUs and without hosting anything on this server.

### 2026-12-24 Handoff package for the owner's server [S0.13]

- Added `HANDOFF.md` (briefing and first-session steps), `scripts/setup.sh`, a pre-commit hook running `pnpm check`, and Claude Code permissions in `.claude/settings.json`.
- Switched the workflow to local git mode until the owner provides a GitHub repository; added `docs/runbooks/connect-github.md` for that step.
- Next: first session on the server does `S0.14`, then `S1.02`.

### 2026-12-11 Stage 0 foundation

- Created monorepo (pnpm 12, TypeScript 7, Biome 2, Vitest 5, fast-check), CI workflow, docs, ADRs 0001 to 0009, agent instructions and skills.
- Seeded `packages/core` with `money.ts` (S1.01) and `voucher-balance.ts` (part of S1.09), 46 tests passing. A property test caught a real bug (negative amounts did not round-trip through format and parse), now fixed.
- Remaining Stage 0 items are human tasks (S0.07 to S0.12).
