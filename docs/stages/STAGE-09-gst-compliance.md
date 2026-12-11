# Stage 9: GST compliance and government integrations

**Goal:** generate e-invoices and e-way bills through a licensed GST Suvidha Provider (GSP), and prepare GSTR-1, GSTR-3B and GSTR-2B reconciliation, with every rule reviewed by a CA. This reaches **Milestone M4, compliance**.

**Read first:** `docs/compliance/gst.md` (and update it first: rules change often), `docs/RULES.md`.

> Every rule implemented in this stage must be verified against current official sources (GST portal, CBIC notifications, e-invoice and e-way bill portal documentation) **at the time of implementation**, recorded with its source and date in `docs/compliance/gst.md`, and reviewed by the CA. Do not rely on rules written earlier in this repo without re-checking them.

## Checklist

- [ ] **S9.01** (human + agent) Compare 2 to 3 GSPs/ASPs on price, API quality, sandbox access, support and uptime; ADR with the choice; sign up for sandbox (human)
- [ ] **S9.02** Update `docs/compliance/gst.md` with current rules for e-invoicing (applicability threshold, time limits for reporting and cancellation, mandatory fields), e-way bills (thresholds, validity, Part A/B) and return formats
- [ ] **S9.03** E-invoice: build the IRP JSON from our invoice, submit via GSP, store IRN, acknowledgement number and date, and signed QR code; print QR on the invoice; cancellation within the allowed window; handle duplicates and errors
- [ ] **S9.04** E-way bill: generate from an invoice or a stock transfer, update Part B (vehicle), extend validity, cancel; store EWB number and validity
- [ ] **S9.05** Offline behaviour: invoices created offline are provisional; e-invoice is requested automatically once synced; UI warns if goods are about to leave without a required e-way bill
- [ ] **S9.06** GSTR-1: B2B, B2C (large and small), credit/debit notes, exports if needed, HSN summary, document summary; JSON in the portal's offline-tool format; validation report before export
- [ ] **S9.07** GSTR-3B: summary computed from books, with drill-down to vouchers
- [ ] **S9.08** GSTR-2B reconciliation: import the 2B JSON, match against purchase register (GSTIN, invoice number, date, amounts with tolerance), show matched, mismatched and missing; mark for follow-up
- [ ] **S9.09** TDS/TCS basics if pilots need them (confirm with pilots and CA first)
- [ ] **S9.10** Compliance test suite: one test per rule, each citing its source in `compliance/gst.md`
- [ ] **S9.11** (human) CA reviews one full month of a pilot's returns produced by the system

## Exit criteria

- E-invoice and e-way bill working in the GSP sandbox and then production for one pilot.
- S9.11 sign-off recorded in `STATUS.md`.
- A written process in `docs/compliance/gst.md` for how rule changes are tracked and shipped.
