# 0002: Money as integer paise

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S1.01

## Context

Floating-point numbers cannot represent most decimal fractions exactly (`0.1 + 0.2 !== 0.3`). In accounting, a one-paisa error makes books not balance and destroys trust.

## Decision

- Money is an integer number of paise, typed as the branded `Paise` type in `packages/core/src/money.ts`.
- Stored as a JavaScript `number` that must be a safe integer (up to about 90 lakh crore rupees), as `bigint` columns in PostgreSQL and `INTEGER` in SQLite.
- Multiplication and division use `BigInt` internally so intermediate values never lose precision.
- One rounding rule for money: half away from zero, through `divideRoundHalfAwayFromZero`. Tax-specific rounding rules are added in S1.12 only after CA review.
- Percentages (GST rates, discounts) are integer basis points: 18% = 1800.
- Voucher lines store a side (Dr/Cr) and a positive amount.
- Splitting an amount (discounts, round-off) uses `allocate`, which never loses or creates a paisa.

## Alternatives considered

- **`bigint` everywhere:** safest, but awkward in JSON, React and SQLite drivers. Safe-integer numbers cover any realistic amount for our users.
- **Decimal library (decimal.js, big.js):** heavier, slower, and still tempts people to use arbitrary precision where accounting needs exactly two decimals.
- **Storing rupees as `numeric(18,2)` and numbers in JS:** brings floating point back in the application.

## Consequences

- Parsing user input and file data must go through `parseRupees`, which rejects more than two decimals instead of silently rounding.
- Integrations convert at the boundary (Tally amounts are signed decimal strings).
- A quantity times a rate must use the helpers from S1.02, never `qty * rate`.
