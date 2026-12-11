# @distro/api

**Status:** not started. Built in Stage 4 (see `docs/PLAN.md`).

The cloud API server. Multi-tenant, authenticates users and devices, validates every write with `@distro/core`, stores data in PostgreSQL through `@distro/db`, and serves the sync protocol from `@distro/sync`.

**Planned stack:** Node.js 24, Fastify, Zod (confirm with an ADR at the start of Stage 4).

When this stage starts, create `package.json`, `tsconfig.json` (extending `../../tsconfig.base.json`) and `src/`, following `packages/core` as the pattern.
