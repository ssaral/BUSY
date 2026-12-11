# BUSY integration notes

Status: **based on public help pages only; the XML format is not publicly documented**. Real sample files (S10.01) are the specification. Fill this file in S10.02.

## What BUSY offers

- No open, documented API. BUSY's help pages say there is no default option to integrate with third-party software, and direct people to authorised channel partners for paid custom integrations. The same pages also mention "BUSY API Services" as a plugin; **investigate at the start of Stage 10** whether it is available to us and what it allows.
- **XML export and import** of masters and transactions: Administration > Data Export Import > Data Export/Import XML. On export you pick masters or transactions and select which fields to include. On import you pick the XML file and match the source and target company configuration. BUSY recommends taking a backup before importing.
- **Excel import** of data, and a **Tally-to-BUSY utility** for migration from Tally.
- Source: busy.in FAQs (third-party services and data export/import pages). Checked 2026-12-11.

## Our approach

1. Get a BUSY installation (trial or licensed) for testing. Keep the BUSY version number with every sample, because formats may change between releases.
2. Export the full field set for masters and transactions from a real (anonymized) distributor company.
3. Document every element observed, with examples, in this file.
4. Build importers first (migration from BUSY is the main use), then exporters that BUSY's own import accepts.
5. Reuse the Stage 3 reconciliation harness to prove correctness.

## Terms that differ from Tally

| BUSY             | Tally / our model |
| ---------------- | ----------------- |
| Material centre  | Godown            |
| Account master   | Ledger            |
| _(add as found)_ |                   |

## Format notes

_(Fill in from samples in S10.02: root element, encoding, master types, voucher types, how GST, batches and bill references appear, sign conventions.)_

## Lessons

Record every surprise here, with the test that now covers it.
