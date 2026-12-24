# GST and statutory compliance rules

> **Every rule in this file must be verified against an official source before code relies on it,** and reviewed by the CA. GST rules, thresholds and formats change often. Each rule records its source and the date it was checked. Rules marked `UNVERIFIED` are only a starting list of what to check; do not implement them as written.

Official sources to check: GST portal (gst.gov.in), CBIC (cbic-gst.gov.in) acts, rules, notifications and circulars, the e-invoice portal (einvoice1.gst.gov.in) and its API documentation, the e-way bill portal (ewaybillgst.gov.in), MCA (mca.gov.in), and MeitY for the DPDP Act and Rules.

## How to add or change a rule

1. Find the official source (act section, rule number, notification number or portal document).
2. Write the rule below in plain words, with the source and the date you checked.
3. Add or update a test in `packages/core` named after the rule ID, for example `GST-INV-01`.
4. Mark it `NEEDS CA REVIEW` until the CA confirms; then record the review in `docs/STATUS.md` under Sign-offs.

## Rules

Format: **ID. Rule.** Status. Source. Checked on.

### Tax invoices

- **GST-INV-01. Invoice numbers** are unique within a financial year, issued in one or more consecutive series, at most 16 characters, using letters, digits, hyphen and slash. `UNVERIFIED` (believed to be Rule 46(b) of the CGST Rules). Affects S1.11 and ADR 0006.
- **GST-INV-02. Mandatory invoice fields** (supplier and recipient details, GSTIN, HSN, place of supply, taxable value, rate and amount per tax, and others). `UNVERIFIED` (Rule 46). Affects S5.08.
- **GST-INV-03. HSN digits on invoices** depend on the supplier's aggregate turnover (4 or 6 digits). `UNVERIFIED`. Affects S2.03, S9.06.

### Tax calculation

- **GST-TAX-01. Intra-state supply** attracts CGST + SGST (or UTGST); **inter-state** attracts IGST; decided by place of supply. `UNVERIFIED` (IGST Act place-of-supply sections). Affects S1.12.
- **GST-TAX-02. Rates are data with effective dates, never hard-coded slabs.** The rate structure was rationalised in September 2025 (mainly 5% and 18%, with a higher rate for specified goods). `UNVERIFIED`: confirm current rates and the status of compensation cess. Affects S2.03.
- **GST-TAX-03. Rounding** of tax amounts per line and of the invoice total (round-off to the nearest rupee is common practice; tax payable is rounded to the rupee under the Act). `UNVERIFIED`, `NEEDS CA REVIEW`. Affects S1.12.
- **GST-TAX-04. Reverse charge, exempt, nil-rated, non-GST and composition** treatment. `UNVERIFIED`. Affects S1.12.

### E-invoicing

- **GST-EINV-01. Applicability threshold** by aggregate turnover (believed ₹5 crore). `UNVERIFIED`. Affects S9.03.
- **GST-EINV-02. Reporting time limit** for larger taxpayers (believed 30 days from invoice date above a turnover threshold). `UNVERIFIED`.
- **GST-EINV-03. Cancellation window** on the IRP (believed 24 hours). `UNVERIFIED`.

### E-way bills

- **GST-EWB-01. Threshold** consignment value (believed ₹50,000, with state variations). `UNVERIFIED`. Affects S9.04.
- **GST-EWB-02. Validity** by distance. `UNVERIFIED`.

### Returns

- **GST-RET-01. GSTR-1** sections, due dates, monthly versus quarterly (QRMP) filing. `UNVERIFIED`. Affects S9.06.
- **GST-RET-02. GSTR-3B** sections and due dates. `UNVERIFIED`. Affects S9.07.
- **GST-RET-03. GSTR-2B** format and ITC matching rules. `UNVERIFIED`. Affects S9.08.

### GSTIN

- **GST-ID-01. GSTIN format:** 15 characters: 2-digit state code, 10-character PAN, entity number, a letter (Z by default), and a check character (Luhn mod 36 over the first 14). Implemented in S1.06. `NEEDS CA REVIEW`: the checksum is a widely confirmed convention (python-stdnum's GSTIN module), not text from the Act. Test with real GSTINs outside git. Checked on 2026-12-24.
- **GST-ID-02. State codes:** two digits, 01 to 38 and 97, with UTGST in union territories that have no legislature. Implemented in S1.06 from general knowledge. `UNVERIFIED`, `NEEDS CA REVIEW`: confirm the list and the UTGST flags against the GST portal.

## Other statutory rules

- **MCA-AT-01. Audit trail:** companies' accounting software must record an edit log of every change, with the date, and the feature must not be disabled; logs kept for the statutory retention period. `UNVERIFIED` (believed to be the Companies (Accounts) Rules, 2014, Rule 3(1) proviso, applicable from 1 April 2023). Affects ADR 0004, S4.09, S11.06.
- **DPDP-01. Personal data:** consent, notice, retention, rights of data principals, breach reporting. The DPDP Act 2023 and its Rules have phased commencement dates. `UNVERIFIED`; needs legal review. Affects S11.05.

## Rule-change process

_(Write in S9: how rule changes are monitored, for example a monthly check of CBIC notifications and GSTN advisories, and how a change is tested, reviewed and shipped.)_
