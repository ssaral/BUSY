# Stage 4: Database and API

**Goal:** a secure, multi-tenant cloud backend that stores everything in PostgreSQL, enforces the accounting rules at the database level as well as in code, and exposes an API that the web, desktop and mobile apps will use.

**Read first:** `docs/ARCHITECTURE.md`, `docs/RULES.md`, `docs/decisions/0004-immutable-posted-vouchers.md`, `docs/decisions/0009-postgres-server-sqlite-devices.md`, `.claude/rules/database-api.md`.

## Scope

**In:** `packages/db`, `apps/api`, local Postgres via Docker Compose, auth, roles, audit trail, integration tests, backups.

**Out:** offline sync (Stage 6; but design tables so sync can be added), UI, GST government APIs.

## Checklist

- [ ] **S4.01** ADR: API framework (proposed Fastify + Zod) and database access layer (proposed Drizzle or Kysely with SQL migrations)
- [x] **S4.02** `docker-compose.yml` for local Postgres; `.env.example`; scripts to migrate, seed and reset a dev database
- [x] **S4.03** Schema: organisations (tenants), companies, financial years, users, memberships, roles, devices; all masters from Stages 1 and 2; vouchers, voucher versions, ledger lines, item lines, stock movements; number series; external ID mappings; audit log
- [x] **S4.04** Append-only enforcement in the database: posted voucher rows cannot be updated or deleted by the application's database role (privileges plus triggers); alterations insert new versions
- [x] **S4.05** Tenant isolation with PostgreSQL row-level security on every tenant table; a test proves one tenant cannot read or write another's rows even with a crafted request
- [ ] **S4.06** ADR + implementation: authentication for users (proposed phone/email OTP plus password, server sessions) and devices (device tokens issued at registration)
- [ ] **S4.07** Roles and permissions: Owner, Accountant, Operator, Salesperson, Auditor (read-only, for the CA). For example, a salesperson can create orders and receipts but not invoices, and cannot see purchase cost or margins
- [ ] **S4.08** API endpoints: masters (create, alter, list, search), vouchers (create, post, alter, cancel), reports; every write validated by `@distro/core` before touching the database
- [x] **S4.09** Audit trail: every create, alter and cancel records who, which device, when, and the before and after versions; it cannot be switched off (MCA requirement; see `compliance/gst.md`)
- [ ] **S4.10** Integration tests against a real Postgres (CI service container): posting, alteration, cancellation, reports, permissions, tenant isolation
- [ ] **S4.11** API contract: shared Zod schemas or a generated OpenAPI spec, with a typed client the apps will use
- [ ] **S4.12** ADR: hosting (India region, managed Postgres). Daily backups plus point-in-time recovery; a written restore drill in `docs/runbooks/restore.md`, performed once
- [ ] **S4.13** Performance check: a company with 100,000 vouchers returns trial balance and stock summary in under 2 seconds (add indexes or summary tables as needed, without breaking R4)

## Exit criteria

- Integration suite green in CI.
- Tenant isolation and append-only enforcement are proven by tests that attempt the forbidden operation directly in SQL as the app role.
- Restore drill done once and documented.

## Notes

- Use the engine as the single source of business logic. The API is a thin layer: authenticate, authorise, validate with core, persist, audit.
- Every table that devices will sync needs a UUID primary key created by the client, a tenant ID, and created/updated version columns. Plan this now even though sync comes in Stage 6.
