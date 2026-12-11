# Distro (working name)

Offline-first accounting, inventory and field-sales software for Indian distributors and wholesalers with multiple godowns and a field sales team, with two-way data exchange with Tally and BUSY.

> Early development. Stage 0 (foundation) is complete; Stage 1 (accounting engine) is next. See `docs/STATUS.md`.

## Read these first

| Doc                                            | What it tells you                                         |
| ---------------------------------------------- | --------------------------------------------------------- |
| [`docs/VISION.md`](docs/VISION.md)             | The final goal, the users, and what success looks like    |
| [`docs/PLAN.md`](docs/PLAN.md)                 | The 12 stages, their order, milestones and open decisions |
| [`docs/STATUS.md`](docs/STATUS.md)             | Where the project is right now and what is next           |
| [`docs/RULES.md`](docs/RULES.md)               | Rules that protect the correctness of people's books      |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the apps, packages and cloud fit together             |
| [`docs/DOMAIN.md`](docs/DOMAIN.md)             | Indian accounting, GST and distribution terms             |
| [`CLAUDE.md`](CLAUDE.md)                       | How Claude agents (and humans) work in this repo          |

## Getting started

Requirements: Node.js 24 (see `.nvmrc`) and pnpm 12 (`npm install -g pnpm@12` or `corepack enable`).

```bash
pnpm install
pnpm check    # lint, typecheck and tests, the same as CI
```

## Working with Claude Code

Open Claude Code in the repository root. It reads `CLAUDE.md` automatically. Then:

- `/next-task` reads the status and plan, checks the next task is ready, creates a branch and plans the work.
- `/finish-task` verifies the work, ticks the checklist, updates the status and commits.
- `/new-adr` records a design decision.
- `/stage-review` checks whether the current stage's exit criteria are really met.

## Layout

```
apps/
  api/          Cloud API and sync server            (Stage 4)
  web/          Office web app                       (Stage 5)
  desktop/      Office desktop app, offline + Tally  (Stage 7)
  mobile/       Field sales app                      (Stage 8)
packages/
  core/         Pure accounting, inventory and GST engine (Stages 1-2)
  integrations/ Tally and BUSY translators           (Stages 3, 10)
  db/           PostgreSQL schema and migrations     (Stage 4)
  sync/         Offline sync protocol                (Stage 6)
  ui/           Shared React components              (Stage 5)
docs/           Plan, stages, decisions, compliance, integration notes
fixtures/       Anonymized test data only
```
