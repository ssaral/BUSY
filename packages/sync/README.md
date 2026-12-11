# @distro/sync

**Status:** not started. Built in Stage 6 (see `docs/PLAN.md`).

The offline sync protocol shared by the desktop and mobile apps and the server: device outbox, idempotent commands, change feed with cursors, provisional versus final records. Read `docs/decisions/0005-offline-first-sync.md` first.

**Planned stack:** Pure TypeScript protocol plus adapters; evaluate PowerSync and ElectricSQL before building our own (ADR at the start of Stage 6).

When this stage starts, create `package.json`, `tsconfig.json` (extending `../../tsconfig.base.json`) and `src/`, following `packages/core` as the pattern.
