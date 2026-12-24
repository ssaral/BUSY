# 0012: Fastify and Zod for the API, plain SQL for the database

- **Status:** Accepted
- **Date:** 2026-12-24
- **Stage / task:** S4.01

## Context

The API is a thin layer over the engine (R3). The database must enforce rules itself: row-level security, append-only vouchers and balanced postings. Those are PostgreSQL features written in SQL.

## Decision

- **Fastify** serves HTTP and **Zod** validates every request.
- `packages/db` uses **plain SQL** through a small interface with two operations: run a query, and run a transaction for one tenant. One adapter uses `pg` for real servers. Another uses **PGlite**, which is PostgreSQL compiled to WebAssembly, so tests run the real migrations, triggers and row-level security inside the test process with nothing to install or host.
- **Masters are stored as versioned JSON documents** in one table, with the name and kind as real columns. Vouchers keep their full content as JSON too, plus real rows for ledger lines, bill allocations and stock movements, which reports query. The engine validates the JSON before it is stored.

## Alternatives considered

- **Drizzle or Kysely:** typed queries are pleasant, but most of our SQL is policies, triggers and report totals, where a query builder gets in the way. Either can be added later on top of the same interface.
- **One table per master:** more constraints in the database, but every new field needs a migration on the server and on every device. The engine already validates masters, on all of them.
- **Testcontainers:** needs Docker running wherever tests run.

## Consequences

- PGlite runs one connection at a time, so it cannot test locking between two connections. CI should also run the suite on a normal PostgreSQL server (S4.10).
- Money and quantities stay integers in JSON, inside JavaScript's safe range, and `bigint` in columns.
