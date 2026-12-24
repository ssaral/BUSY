# @distro/api

**Status:** in progress (see `docs/STATUS.md`).

The cloud API server. Multi-tenant, authenticates users and devices, validates every write with `@distro/core`, stores data in PostgreSQL through `@distro/db`, and serves the sync protocol from `@distro/sync`.

**Planned stack:** Node.js 24, Fastify, Zod (confirm with an ADR at the start of Stage 4).

