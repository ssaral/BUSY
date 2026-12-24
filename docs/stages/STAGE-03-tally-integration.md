# Stage 3: Tally translators and reconciliation

**Goal:** convert between our domain model and TallyPrime's XML in both directions, and prove the engine is correct by importing real Tally data and matching Tally's own reports to the paisa. This reaches **Milestone M1, engine proven**.

**Read first:** `docs/integrations/tally.md`, `docs/decisions/0008-tally-busy-integration.md`, `fixtures/README.md`, `.claude/rules/integrations.md`.

## Scope

**In:** `packages/integrations` with Tally XML parsing and building, ID mapping, golden-file tests, reconciliation harness, the HTTP client used later by the desktop bridge (tested against recorded responses only).

**Out:** the live desktop bridge (Stage 7), BUSY (Stage 10), UI.

## Checklist

- [x] **S3.01** Create `packages/integrations`; choose the XML library (ADR); XML helpers that preserve Tally's tag names and handle its quirks (encoding, empty tags, `.LIST` suffixes)
- [ ] **S3.02** (human) Provide anonymized TallyPrime exports from at least one real distributor in `fixtures/tally/`: masters, a few months of vouchers, and Tally's own trial balance, stock summary and outstanding reports for the same period (see `fixtures/README.md` for how)
- [ ] **S3.03** Document the observed XML structures in `docs/integrations/tally.md` from the real samples (field names, sign conventions, GST details, bill allocations, batch allocations)
- [x] **S3.04** Import masters: groups, ledgers (with party GST details), units, stock groups, stock items, godowns, batches -> our model; keep Tally's GUID and name for every object
- [x] **S3.05** Import vouchers: all Stage 1 and 2 voucher types with ledger lines, item lines, godown and batch allocations, bill allocations, GST details
- [x] **S3.06** External ID mapping: a pure data structure linking our UUIDs to Tally GUIDs per company, so re-importing the same data updates rather than duplicates
- [ ] **S3.07** Export masters in Tally's import format (`Import Data` envelope)
- [ ] **S3.08** Export vouchers in Tally's import format, including GST, bill-wise and batch details
- [ ] **S3.09** Golden-file tests: each sample XML has an expected parsed JSON; each export has an expected XML; tests fail on any drift
- [x] **S3.10** Reconciliation harness: import a Tally company, compute our trial balance, stock summary and party outstanding, compare with Tally's exported reports, and print a readable diff (which ledger, which item, by how much)
- [ ] **S3.11** Tally HTTP client: build request envelopes, post to a configurable host and port (default 9000), parse responses and Tally's error format; tested only against recorded responses in `fixtures/tally/`
- [ ] **S3.12** (human) Round-trip test on a real TallyPrime installation (Windows): export our data to XML, import into a blank test company in Tally, confirm Tally's trial balance matches ours

## Exit criteria

- The reconciliation harness shows **zero difference** for every sample company in `fixtures/tally/` (trial balance, stock summary, outstanding).
- S3.12 round trip done and recorded in `STATUS.md`.
- Any mismatch that turned out to be an engine bug has a regression test in `packages/core`.

## Notes

- When the engine and Tally disagree, assume our engine is wrong until proven otherwise, then find out why. Record every such finding in `docs/integrations/tally.md` under "Lessons".
- Never commit real data. Anonymize names, GSTINs, phone numbers and addresses; keep amounts and structure.
