# Architecture

## The big picture

```mermaid
flowchart TB
  subgraph Customer office PC
    Tally[TallyPrime or BUSY]
    Desktop[Desktop app<br/>Tauri + SQLite]
    Tally <-- XML over HTTP / XML files --> Desktop
  end
  Mobile[Field sales app<br/>React Native + SQLite]
  Web[Web app<br/>remote access]
  subgraph Cloud, India region
    API[API + sync server]
    DB[(PostgreSQL<br/>source of truth)]
    Jobs[Job workers<br/>GST, backups, reports]
    API --> DB
    Jobs --> DB
  end
  GSP[GST portal via GSP<br/>e-invoice, e-way bill]
  Desktop <-- sync --> API
  Mobile <-- sync --> API
  Web <-- HTTPS --> API
  Jobs <--> GSP
```

## Packages

One TypeScript monorepo, so the accounting rules exist in exactly one place.

| Path                    | Package                | Role                                               | Stage |
| ----------------------- | ---------------------- | -------------------------------------------------- | ----- |
| `packages/core`         | `@distro/core`         | Pure accounting, inventory and GST engine. No I/O. | 1, 2  |
| `packages/integrations` | `@distro/integrations` | Tally and BUSY XML translators, Tally HTTP client  | 3, 10 |
| `packages/db`           | `@distro/db`           | PostgreSQL schema, migrations, data access         | 4     |
| `packages/sync`         | `@distro/sync`         | Offline sync protocol, client and server parts     | 6     |
| `packages/ui`           | `@distro/ui`           | Shared React components                            | 5     |
| `apps/api`              | `@distro/api`          | Cloud API and sync server                          | 4     |
| `apps/web`              | `@distro/web`          | Office UI on the web                               | 5     |
| `apps/desktop`          | `@distro/desktop`      | Office UI as a Windows app, offline, Tally bridge  | 7     |
| `apps/mobile`           | `@distro/mobile`       | Field sales app                                    | 8     |

### Dependency direction

```
apps/*  ->  packages/sync, packages/db, packages/integrations, packages/ui  ->  packages/core
```

`packages/core` depends on nothing in the repo. Nothing depends on an app. Integrations depend only on core. If you need to import "upwards", the design is wrong; stop and ask.

## Key design decisions

Each has a decision record in `decisions/`.

| Decision                                                       | Why                                                     | ADR  |
| -------------------------------------------------------------- | ------------------------------------------------------- | ---- |
| TypeScript monorepo, pnpm workspaces                           | One language, shared engine, one place for rules        | 0001 |
| Money as integer paise                                         | No floating point errors in books                       | 0002 |
| UUIDv7 IDs created on the device                               | Offline records never clash; time-ordered for indexes   | 0003 |
| Posted vouchers are immutable, versioned                       | Audit trail, safe sync, MCA compliance                  | 0004 |
| Offline-first, server is source of truth                       | Work continues without internet; books stay consistent  | 0005 |
| Per-device voucher number series                               | Two offline devices never issue the same invoice number | 0006 |
| Pure core engine shared everywhere                             | Device and server always agree on the maths             | 0007 |
| Tally via XML/HTTP through the desktop app; BUSY via XML files | Tally runs on the customer's PC; BUSY has no open API   | 0008 |
| PostgreSQL on the server, SQLite on devices                    | Strong consistency centrally; reliable local storage    | 0009 |
| Stock valued by moving average or FIFO, across godowns         | Transfers never change value; stable profit per invoice | 0010 |
| Fastify, Zod and plain SQL; PGlite in tests                   | The database enforces rules; tests run real PostgreSQL  | 0012 |
| React, Vite and TanStack, with our own components             | Keyboard-first entry; reusable in the desktop app       | 0013 |

## How a sales invoice flows (target design)

1. An operator enters an invoice in the office app. The UI calls `@distro/core` to compute GST, totals and stock effect as they type.
2. On save, the app creates the voucher with a UUIDv7 and the next number from its device series. Online, it goes straight to the API; offline, it is stored locally as **provisional** and queued in the outbox.
3. The API (or the sync server, when the device reconnects) authenticates the user and device, checks permissions, validates the voucher again with `@distro/core`, writes the voucher, its lines and stock movements in one database transaction, writes the audit entry, and marks it **posted**.
4. Job workers request the e-invoice IRN and e-way bill through the GSP if required, then attach them to the voucher (as a new version, never an in-place edit).
5. Other devices receive the change through the sync change feed. The Tally bridge on the desktop pushes it to Tally if live sync is on.

## Offline conflicts (summary; full rules in Stage 6)

| Situation                                                                                      | What happens                                                               |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Two devices create vouchers offline                                                            | Both accepted; numbers never clash because each device has its own series  |
| A device's voucher fails validation on the server (for example a ledger was deleted meanwhile) | Rejected to the device's "needs attention" queue with the reason           |
| Two devices sell the last 10 units offline                                                     | Both accepted; negative stock alert raised for that item, godown and batch |
| Two devices edit the same master offline                                                       | Last writer wins per field; both versions kept in the audit trail          |
| A salesperson books an order offline                                                           | Always safe: orders do not touch accounts or stock                         |

## Security model (summary; built in Stage 4)

- Users belong to organisations (tenants); every tenant row carries a tenant ID protected by PostgreSQL row-level security.
- Roles: Owner, Accountant, Operator, Salesperson, Auditor. Permissions are checked in the API, never only in the UI.
- Devices are registered and hold their own tokens; a lost phone can be revoked.
- Data hosted in an India region; encrypted in transit and at rest; daily backups with point-in-time recovery.

## Where things go

| You are writing...                           | Put it in                                       |
| -------------------------------------------- | ----------------------------------------------- |
| A calculation, validation or report          | `packages/core`                                 |
| Code that reads or writes Tally/BUSY formats | `packages/integrations`                         |
| SQL, migrations, repositories                | `packages/db`                                   |
| HTTP routes, auth, permissions               | `apps/api`                                      |
| A reusable React component                   | `packages/ui`                                   |
| A screen                                     | `apps/web` (desktop reuses it) or `apps/mobile` |
| Test data                                    | `fixtures/` (anonymized only)                   |
| A decision and its reasoning                 | `docs/decisions/`                               |
