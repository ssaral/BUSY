---
paths:
  - "packages/integrations/**"
  - "fixtures/**"
---

# Rules for Tally and BUSY integration code

- Read `docs/integrations/tally.md` or `docs/integrations/busy.md` first. The real sample files in `fixtures/` are the specification; public docs and memory are not.
- Translators are pure: XML text in, domain objects out (and the reverse). Network and file access live in thin adapters at the edge.
- Convert at the boundary only: Tally's signed amounts and `ISDEEMEDPOSITIVE`, unit-suffixed quantities, `YYYYMMDD` dates. Inside, use `@distro/core` types.
- Parse amounts and quantities exactly (no `parseFloat`). Reject values you cannot parse with a clear error naming the element and its path.
- Keep every external identifier (Tally GUID, master ID, BUSY code) so re-imports update instead of duplicating.
- Every format feature gets a golden-file test: sample input, expected output, committed side by side.
- When a sample surprises you, record it under "Lessons" in the integration doc with the test that covers it.
- Fixtures must be anonymized: no real business names, GSTINs, PANs, phone numbers, emails or addresses. If you see real data, stop and tell the human. Real exports go only in `fixtures/private/`, which is git-ignored.
