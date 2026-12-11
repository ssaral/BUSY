# 0005: Offline-first, with the server as the source of truth

- **Status:** Accepted (design); implementation choice decided in S6.01
- **Date:** 2026-12-11
- **Stage / task:** S6

## Context

Internet in many Indian markets, godowns and smaller towns is unreliable. Cloud-only tools stop working when it drops, which is a key reason distributors stay on desktop Tally. But books edited on several disconnected devices can easily become inconsistent.

## Decision

- Desktop and mobile apps keep a local SQLite copy of the data they need and work fully offline.
- Writes on a device are recorded as commands in an outbox, with idempotency keys. The record is **provisional** until the server accepts it.
- The server validates every command with `@distro/core`, applies it in a transaction, and publishes changes through a per-company change feed. The server's database is the source of truth.
- Conflict policy: vouchers never conflict (immutable, per-device numbers); master edits are last-writer-wins per field with audit; stock oversell is accepted with a negative-stock alert; anything invalid is rejected to a "needs attention" queue with the reason.
- Sales orders are always safe offline because they do not affect accounts or stock.
- E-invoice and e-way bill need the government portal, so they happen only after sync.

## Alternatives considered

- **Cloud-only with a good web app:** fails the core promise.
- **Desktop-only with periodic upload (like Tally hosting):** no real-time field sales; still single-PC.
- **Peer-to-peer or CRDT merge of accounting data:** CRDTs merge text and sets well but cannot enforce accounting invariants like "debits equal credits" or "invoice numbers are consecutive".

## Consequences

- Every synced table needs client-generated UUIDs (0003), tenant IDs and version columns from Stage 4.
- The UI must show provisional, posted and rejected states clearly.
- Chaos testing (S6.08) is mandatory before any offline release.
