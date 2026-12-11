# 0007: The core engine is pure and shared everywhere

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S1

## Context

Calculations run on the server, in the browser, on Windows desktops and on Android phones. If any of them computed tax, totals or stock differently, offline devices and the server would disagree and books would drift.

## Decision

`packages/core` contains all business logic as pure functions: data in, data out. It has no I/O, no network, no file system, no environment access, no `Date.now()` and no `Math.random()`. Time and IDs are injected. Its `tsconfig` loads no ambient platform types (`"types": []`), so using `process` or Node APIs fails to compile. Expected failures return a `Result`; programmer errors throw.

## Alternatives considered

- **Logic in the API, thin clients:** breaks offline.
- **Logic duplicated per platform:** guaranteed drift.

## Consequences

- The engine is easy to test exhaustively, including property-based tests.
- Persistence, caching and performance tricks live outside it.
