# Stage 10: BUSY translators

**Goal:** import from and export to BUSY using its XML data export/import feature, so BUSY users can migrate and CAs who use BUSY can receive data.

**Read first:** `docs/integrations/busy.md`, `docs/decisions/0008-tally-busy-integration.md`, Stage 3 code (reuse its patterns and reconciliation harness).

## Checklist

- [ ] **S10.01** (human) Install BUSY (trial or licensed) and provide anonymized XML exports of masters and transactions from at least one real distributor, plus BUSY's own trial balance and stock summary for the same period, in `fixtures/busy/`
- [ ] **S10.02** Document the observed BUSY XML format in `docs/integrations/busy.md` (it is not publicly documented like Tally's, so the samples are the specification)
- [ ] **S10.03** Import BUSY masters (accounts, items, units, godowns/material centres, batches) with ID mapping
- [ ] **S10.04** Import BUSY transactions (sales, purchase, returns, receipts, payments, journals, stock transfers)
- [ ] **S10.05** Export masters and transactions as XML that BUSY's import accepts
- [ ] **S10.06** Golden-file tests and reconciliation harness runs (reuse Stage 3)
- [ ] **S10.07** Migration wizard in the web app: upload BUSY export, preview what will be created, map ambiguous items, import, show reconciliation result
- [ ] **S10.08** (human) Round trip on a real BUSY installation

## Exit criteria

- Zero-difference reconciliation on every BUSY sample company.
- S10.08 recorded in `STATUS.md`.
