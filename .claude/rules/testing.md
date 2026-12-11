---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
---

# Rules for tests

- Test behaviour, not implementation. Test names read as sentences: `it("rejects a contra voucher that touches a party ledger")`.
- For accounting invariants, write fast-check properties: balancing, stock conservation, allocation sums, format/parse round trips, alteration-then-revert leaves reports unchanged. Use at least the default 100 runs locally; key invariants should set `numRuns: 1000`.
- When a property test finds a failure, keep the shrunk counterexample as a named example test too.
- Use realistic Indian data in examples (GST rates in basis points, Indian amounts, FY 2026-27) but never real businesses or GSTINs.
- Never delete or weaken a failing test to get green. Fix the code, or ask the human if the test's expectation might be wrong (for example a GST rule).
- Database and API tests use a real PostgreSQL; engine tests need no setup at all.
