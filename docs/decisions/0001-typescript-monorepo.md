# 0001: TypeScript monorepo with pnpm workspaces

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S0.01

## Context

The product has a server, a web app, a desktop app, a mobile app and integration code. The accounting rules (GST, balancing, stock, valuation) must behave identically on all of them, especially because devices work offline. The project is built by one developer with Claude agents.

## Decision

One repository, TypeScript everywhere, pnpm workspaces. Shared logic lives in `packages/*`; deployable things in `apps/*`. Tooling: TypeScript in strict mode, Biome for lint and format, Vitest and fast-check for tests, GitHub Actions for CI. Source files import each other with `.ts` extensions so Node 24 can run them directly and bundlers handle them without a build step for internal packages.

## Alternatives considered

- **Separate repositories per app:** rules would be duplicated or versioned separately and drift.
- **Kotlin/Java or Go backend:** fine languages, but then the engine would be written twice (once for devices in TypeScript).
- **Turborepo or Nx:** useful later for caching; not needed at this size. Easy to add.

## Consequences

- One `pnpm check` validates everything.
- Desktop (Tauri) needs a small amount of Rust for the shell; that is acceptable.
- Everyone must keep `packages/core` free of platform-specific code (see 0007).
