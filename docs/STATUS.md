# Status

> Agents: read this first in every session, and update it at the end of every task (the `/finish-task` skill does this). Keep the log short: newest entry at the top, one entry per session or task, five lines at most.

## Now

- **Current stage:** Stage 1, Accounting engine (`docs/stages/STAGE-01-accounting-engine.md`)
- **Next task:** `S1.02` Quantity and Rate types
- **Milestone in progress:** M1, engine proven

## Blocked or waiting on a human

| Item           | Waiting for                                                                | Blocks               |
| -------------- | -------------------------------------------------------------------------- | -------------------- |
| S0.07 to S0.10 | Owner: push to GitHub, protect `main`, decide public/private, product name | Nothing yet          |
| S0.11          | Owner: find a CA reviewer                                                  | Stage 1 exit (S1.20) |
| S0.12, S3.02   | Owner: anonymized Tally exports from a pilot distributor                   | Stage 3              |

## Sign-offs

Record CA reviews, pilot results and real-installation tests here with the date.

| Date | What | By  | Notes |
| ---- | ---- | --- | ----- |
|      |      |     |       |

## Log

### 2026-12-11 Stage 0 foundation

- Created monorepo (pnpm 12, TypeScript 7, Biome 2, Vitest 5, fast-check), CI workflow, docs, ADRs 0001 to 0009, agent instructions and skills.
- Seeded `packages/core` with `money.ts` (S1.01) and `voucher-balance.ts` (part of S1.09), 46 tests passing. A property test caught a real bug (negative amounts did not round-trip through format and parse), now fixed.
- Remaining Stage 0 items are human tasks (S0.07 to S0.12).
