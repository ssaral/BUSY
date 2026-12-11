# Stage 6: Sync engine

**Goal:** a sync protocol that lets office PCs and salespeople's phones keep working without internet and merge their work into the server later, without ever corrupting the books.

**Read first:** `docs/decisions/0005-offline-first-sync.md`, `docs/decisions/0006-per-device-number-series.md`, `docs/decisions/0004-immutable-posted-vouchers.md`, `docs/RULES.md`.

## Scope

**In:** `packages/sync` (protocol, client library, server handlers), device registration, conflict policy, chaos tests.

**Out:** the desktop and mobile apps themselves (Stages 7 and 8 use this).

## Checklist

- [ ] **S6.01** ADR: build our own sync or adopt an existing engine (evaluate PowerSync and ElectricSQL, plus any newer option, against our rules: server validates every write, append-only vouchers, provisional state, per-tenant partial sync). Record pricing, maturity and lock-in
- [ ] **S6.02** Device registration: a device gets an ID, a token and its own number-series prefix per voucher type (see `decisions/0006`)
- [ ] **S6.03** Outbox (device to server): writes are recorded locally as commands with idempotency keys (UUIDs); sent in order; the server validates each with `@distro/core` and replies accepted or rejected with reasons; resending never double-posts
- [ ] **S6.04** Change feed (server to device): per-tenant, per-company changes since a cursor; devices subscribe only to the data their role needs (a salesperson's phone gets parties, items, prices, stock and their own orders, not the full ledger)
- [ ] **S6.05** Record states on devices: provisional until the server accepts; final after; rejected entries go to a "needs attention" queue with the reason; the UI can show all three
- [ ] **S6.06** Conflict policy, implemented and tested: posted vouchers never conflict (append-only, unique per-device numbers); master edits use last-writer-wins per field with an audit entry; stock oversell is accepted and raises a negative-stock alert; anything else is rejected to the queue
- [ ] **S6.07** Server-side ordering and idempotency stored in the database (Stage 4 tables extended)
- [ ] **S6.08** Chaos tests: two devices offline for a simulated 48 hours making conflicting edits; random disconnects mid-sync; duplicated and reordered messages; device clock wrong by days. After reconnecting, the server's books equal a single-device replay of all accepted commands
- [ ] **S6.09** Bandwidth: initial sync and incremental sync sizes measured for a 50,000-voucher company; compressed payloads; works on slow mobile data

## Exit criteria

- Chaos test suite green in CI.
- A written explanation in `docs/ARCHITECTURE.md` of exactly what happens in each conflict case, so support can explain it to a customer.
