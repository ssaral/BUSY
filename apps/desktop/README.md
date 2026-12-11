# @distro/desktop

**Status:** not started. Built in Stage 7 (see `docs/PLAN.md`).

The office desktop app for Windows. Wraps the `apps/web` UI, keeps a local SQLite copy of the books so work continues offline, syncs through `@distro/sync`, and acts as the live bridge to TallyPrime running on the same PC (XML over HTTP on port 9000).

**Planned stack:** Tauri 2, SQLite (confirm with an ADR at the start of Stage 7).

When this stage starts, create `package.json`, `tsconfig.json` (extending `../../tsconfig.base.json`) and `src/`, following `packages/core` as the pattern.
