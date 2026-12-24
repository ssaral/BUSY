# @distro/db

**Status:** in progress (see `docs/STATUS.md`).

PostgreSQL schema, migrations and data-access code for the server. Enforces append-only posted vouchers, row-level tenant isolation and the audit trail at the database level, not only in application code.

**Planned stack:** Drizzle ORM or Kysely, plain SQL migrations (confirm with an ADR at the start of Stage 4).

