# @distro/web

**Status:** not started. Built in Stage 5 (see `docs/PLAN.md`).

The office app's user interface, served as a web app for remote access. The same UI is wrapped by `apps/desktop` for offline use. Keyboard-first: an accountant must be able to enter vouchers without touching the mouse.

**Planned stack:** React, Vite, TanStack Router and Query, components from `@distro/ui` (confirm with an ADR at the start of Stage 5).

When this stage starts, create `package.json`, `tsconfig.json` (extending `../../tsconfig.base.json`) and `src/`, following `packages/core` as the pattern.
