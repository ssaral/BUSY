# 0009: PostgreSQL on the server, SQLite on devices

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S4, S7, S8

## Context

Accounting data needs strict transactions and constraints. Devices need a reliable embedded store that survives the browser clearing its cache.

## Decision

- **Server:** PostgreSQL (managed, India region) with transactions, constraints, row-level security for tenant isolation, and privileges/triggers enforcing append-only vouchers.
- **Devices:** SQLite in the desktop app (Tauri) and mobile app (React Native), holding the subset of data each device needs.
- Browser storage (IndexedDB) is not used for books; the web app is online-only.

## Alternatives considered

- **MySQL:** weaker row-level security story.
- **A document database:** poor fit for relational accounting data and constraints.
- **IndexedDB for an offline web app:** can be evicted by the browser; not trustworthy for books.

## Consequences

- Schema must work in both engines for synced tables (keep types simple: integers for money, text UUIDs on SQLite).
- Desktop and mobile need their own migration runner.
