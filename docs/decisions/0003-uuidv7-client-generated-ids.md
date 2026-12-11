# 0003: UUIDv7 IDs generated where the record is created

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S1.03

## Context

Devices create records offline (vouchers, orders, receipts). If the database assigned IDs, offline records would have no ID until sync, and references between them (an order and its lines) would break.

## Decision

Every record gets a UUIDv7 when it is created, on whichever device or server creates it. UUIDv7 is time-ordered, so database indexes stay efficient. ID generation is behind an `IdGenerator` interface so `packages/core` stays pure and tests are deterministic. Human-readable numbers (invoice numbers) are separate from IDs (see 0006).

## Alternatives considered

- **Database sequences:** cannot work offline.
- **UUIDv4:** random order fragments indexes.
- **ULID:** similar benefits, but UUID is natively supported by PostgreSQL's `uuid` type.

## Consequences

- External IDs (Tally GUIDs, BUSY codes) are stored in a mapping table, never used as our primary keys.
- Clock skew on a device only affects ordering, never uniqueness.
