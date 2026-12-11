---
paths:
  - "packages/core/**"
---

# Rules for packages/core (the engine)

- Pure functions only. No imports of `node:*`, `fs`, `http`, database clients, React, or anything that does I/O. The tsconfig loads no ambient types (`"types": []`); do not add any.
- No `Date.now()`, `new Date()` without arguments, `Math.random()` or `crypto.randomUUID()` inside the engine. Accept a `Clock` or `IdGenerator` parameter instead.
- Money: always `Paise` and the helpers in `money.ts`. Never `*` or `/` on money directly; use `multiplyRatio`, `applyBasisPoints`, `allocate`. Never `parseFloat`.
- Return `Result<T, E[]>` for validation failures and collect all errors, not just the first. Error objects have a stable `code` string and the data needed to show a helpful message; no user-facing English inside the engine.
- Inputs and outputs are plain readonly objects. Never mutate inputs; return new values.
- Every exported function has a doc comment. If it implements a GST or legal rule, cite the rule ID from `docs/compliance/gst.md`.
- Each new module gets example tests and, for any invariant (balancing, stock conservation, allocation sums), a fast-check property test.
- Export new public API through `src/index.ts`.
