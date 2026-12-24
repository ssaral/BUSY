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

- **GST-INV-01. Invoice numbers** are consecutive, in one or more series, unique within a financial year, at most 16 characters, using letters, digits, hyphen and slash. Source: Rule 46(b), CGST Rules 2017 (cbic-gst.gov.in). Read through search extracts on 2026-12-24 because the CBIC page could not be opened. Implemented in S1.11. `NEEDS CA REVIEW`. See also ADR 0006.
- **GST-INV-02. Mandatory invoice fields:** supplier's name, address and GSTIN; number; date; recipient's name, address and GSTIN; the recipient's address, state and code when unregistered and the taxable value is ₹50,000 or more (or on request); HSN; description; quantity and unit; total value; taxable value after discount; rate and amount of each tax; place of supply with the state for inter-state supplies; delivery address when different; whether reverse charge applies; signature. An invoice to an SEZ unit carries an endorsement. Three copies marked ORIGINAL FOR RECIPIENT, DUPLICATE FOR TRANSPORTER and TRIPLICATE FOR SUPPLIER. Source: Rules 46 and 48, CGST Rules 2017 Part A, copy on gstcouncil.gov.in consolidated to 1 June 2021, read on 2026-12-24. **Later amendments were not checked.** Implemented in S5.08; a printed document lists what it lacks. `NEEDS CA REVIEW`.
- **GST-INV-04. Bill of supply and combined invoice.** Exempt goods, and all sales by a composition supplier, go on a bill of supply without tax. A single "invoice-cum-bill of supply" may cover taxable and exempt goods sold to an unregistered buyer. A composition supplier prints "composition taxable person, not eligible to collect tax on supplies". Source: Rules 5(1)(f), 46A and 49, same copy, read on 2026-12-24. Implemented in S5.08. `NEEDS CA REVIEW`: one tax invoice is printed for a registered buyer who gets both taxable and exempt goods.
- **GST-INV-05. Credit and debit notes** show the number and date of the original invoice (Rule 53(1A)). **Delivery challans** show HSN, quantity, taxable value and tax, with copies marked for CONSIGNEE, TRANSPORTER and CONSIGNER (Rule 55). Same copy, read on 2026-12-24. Implemented in S5.08. `NEEDS CA REVIEW`: when a challan may be used instead of an invoice.
- **GST-INV-03. HSN digits on invoices** depend on the supplier's aggregate turnover (4 or 6 digits). `UNVERIFIED`. Affects S2.03, S9.06.

### Tax calculation

- **GST-TAX-01. Route and place of supply.** Supplier and place of supply in the same state: CGST + SGST (UTGST in some union territories). Different states: IGST. Supplies to or by an SEZ unit are always inter-state. For goods, the place of supply is where delivery to the buyer ends; for "bill to, ship to" it is the buyer's principal place of business; for an unregistered buyer it is the address on the invoice, or the supplier's location if none is recorded. Source: IGST Act 2017, sections 7(1), 7(5)(b), 8(1), 10(1)(a), (b) and (ca), read in the copy on mahagst.gov.in. Checked on 2026-12-24. Implemented in S1.12. `NEEDS CA REVIEW`.
- **GST-TAX-02. Rates are data with effective dates, never hard-coded slabs.** The structure changed to mainly 5%, 18% and 40% from 22 September 2025. Source: search extracts of gstcouncil.gov.in and PIB material, 2026-12-24. The position of compensation cess and tobacco in 2026 is `UNVERIFIED`. Affects S2.03.
- **GST-TAX-03. Rounding.** CGST Act section 170 rounds tax payable to the nearest rupee: 50 paise or more goes up, less is ignored. Source: copy on cggst.com, read 2026-12-24. **Our reading, `NEEDS CA REVIEW`:** tax on each invoice line is kept to the paisa, and only the invoice total is rounded to the rupee, with the difference in a round-off ledger. Ask the CA whether tax should instead be computed per rate on the invoice total. Implemented in S1.12.
- **GST-TAX-04. Reverse charge, exempt and composition.** Under reverse charge the supplier adds no tax and the buyer owes it. Exempt, nil-rated and non-GST lines carry no tax. Composition and unregistered suppliers charge no tax. `UNVERIFIED` (no official source opened yet), `NEEDS CA REVIEW`. Implemented in S1.12.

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

### Units

- **GST-UQC-01. Unit quantity codes** used in returns (PCS, KGS, BOX and others). Implemented in S2.01 from general knowledge. `UNVERIFIED`, `NEEDS CA REVIEW`: compare with the list on the GST portal.

## Other statutory rules

- **MCA-AT-01. Audit trail:** companies' accounting software must record an edit log of every change, with the date, and the feature must not be disabled; logs kept for the statutory retention period. `UNVERIFIED` (believed to be the Companies (Accounts) Rules, 2014, Rule 3(1) proviso, applicable from 1 April 2023). Affects ADR 0004, S4.09, S11.06.
- **DPDP-01. Personal data:** consent, notice, retention, rights of data principals, breach reporting. The DPDP Act 2023 and its Rules have phased commencement dates. `UNVERIFIED`; needs legal review. Affects S11.05.

## Rule-change process

_(Write in S9: how rule changes are monitored, for example a monthly check of CBIC notifications and GSTN advisories, and how a change is tested, reviewed and shipped.)_
