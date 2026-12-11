# 0008: Tally via XML over HTTP through the desktop app; BUSY via XML files

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S3, S7.07, S10

## Context

Most distributors and their CAs use Tally or BUSY. Two-way data exchange is the biggest adoption feature. The two products integrate very differently:

- **TallyPrime** exposes data and operations as XML over HTTP when its HTTP server is enabled (default port 9000). Requests import data or export data, collections, objects or functions. Tally runs on the customer's own PC, so our cloud cannot reach it directly. Source: TallyPrime developer reference (help.tallysolutions.com, XML integration pages), checked 2026-12-11.
- **BUSY** states in its help pages that there is no built-in way to integrate with third-party software (customisation goes through its channel partners). It does provide XML export and import of masters and transactions from its Administration menu, and Excel import. Source: busy.in FAQs, checked 2026-12-11.

## Decision

- All format translation is pure code in `packages/integrations`, tested with golden files from real anonymized samples.
- **Tally:** file-based import/export in the web app (Stage 5), and a live bridge inside the desktop app that talks to Tally on `localhost:9000` (Stage 7).
- **BUSY:** XML file import/export only, reverse-engineered from real sample files (Stage 10).
- Every imported object keeps its external ID (Tally GUID, BUSY code) in a mapping table so re-imports update instead of duplicating.

## Alternatives considered

- **TDL add-on inside Tally:** needs Tally-specific development and distribution; XML over HTTP covers what we need.
- **Excel-based exchange:** lossy (GST and bill-wise details are hard to round-trip).

## Consequences

- Stage 3 and Stage 10 cannot finish without real sample data from the owner.
- If BUSY changes its XML format between versions, golden tests will catch it; keep samples per BUSY version.
