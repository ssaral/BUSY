# Distro (working name)

Offline-first accounting, inventory and field-sales software for Indian distributors and wholesalers with multiple godowns and a field sales team, with two-way data exchange with Tally and BUSY.

> Early development. The accounting and stock engine, the Tally translator, the API and the office web app are built and tested, but not yet reviewed by a chartered accountant or tried with real data. Do not keep real books in it. See `docs/STATUS.md`.

**Handing this to Claude Code on a new machine?** Open Claude Code in this folder and say: *"Read HANDOFF.md and follow the first-session steps."*

## Read these first

| Doc                                            | What it tells you                                         |
| ---------------------------------------------- | --------------------------------------------------------- |
| [`HANDOFF.md`](HANDOFF.md)                     | Briefing and first-session steps for a new machine        |
| [`docs/VISION.md`](docs/VISION.md)             | The final goal, the users, and what success looks like    |
| [`docs/PLAN.md`](docs/PLAN.md)                 | The 12 stages, their order, milestones and open decisions |
| [`docs/STATUS.md`](docs/STATUS.md)             | Where the project is right now and what is next           |
| [`docs/RULES.md`](docs/RULES.md)               | Rules that protect the correctness of people's books      |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the apps, packages and cloud fit together             |
| [`docs/DOMAIN.md`](docs/DOMAIN.md)             | Indian accounting, GST and distribution terms             |
| [`CLAUDE.md`](CLAUDE.md)                       | How Claude agents (and humans) work in this repo          |

## Getting started

Requirements: git, Node.js 24 (see `.nvmrc`; 22.12 or newer works) and pnpm 12. The setup script checks these, installs pnpm if needed, installs dependencies, turns on the pre-commit hook and runs all checks:

```bash
bash scripts/setup.sh
pnpm check    # lint, typecheck and tests: the same as CI and the pre-commit hook
```

To look around the app with made-up data and nothing else to install, run `pnpm demo` and open http://localhost:5173 (sign in as `demo@example.com`, password `a long enough password`). Everything is gone when you stop it. To run it with a real database, see `docs/runbooks/database.md`.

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
docs/           Plan, stages, decisions, compliance, integration notes, runbooks
fixtures/       Anonymized test data only
scripts/        setup.sh
.githooks/      pre-commit hook (runs pnpm check)
.claude/        Agent rules, skills and permissions
```
