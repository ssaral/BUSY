# Handoff to Claude Code

> **To the owner:** unzip this folder on your server, open Claude Code in it, and say:
> **"Read HANDOFF.md and follow the first-session steps."**
>
> **To the Claude agent:** you are taking over this project from a planning conversation that you cannot see. Everything you need from that conversation is in this file and in `docs/`. Read this file fully before doing anything else.

## 1. The project in one paragraph

We are building an offline-first accounting, inventory and field-sales platform for Indian **distributors and wholesalers with multiple godowns and a field sales team**. It must import from and export to both **Tally** and **BUSY**, and let users work from anywhere (web, desktop, phone) even when the internet drops. The final goal is in `docs/VISION.md`, and the full build is mapped in `docs/PLAN.md` as 12 stages (0 to 11) with five milestones.

## 2. Who you are working with

- The **owner** is a developer building this product personally, with Claude agents doing much of the coding. They are the only human on the project for now and are in India (IST, UTC+05:30).
- The owner is not necessarily an accountant. Explain accounting and GST points in plain words when you ask about them.
- A Chartered Accountant (CA) reviewer and pilot distributors are still being found (Stage 0 owner tasks). Do not invent their answers.
- The owner will provide a **GitHub repository later**. It is not needed yet. Until then the project runs in **local mode** (section 6).

## 3. Decisions already made in planning (and why)

These were discussed and agreed with the owner. Do not reopen them without a strong reason and the owner's agreement. Each has a decision record in `docs/decisions/`.

| Decision | Why | Record |
|---|---|---|
| Start with one segment: distributors and wholesalers with several godowns and a field team | A new product wins by being clearly better for one group first; "every business" is the trap | `docs/VISION.md` |
| Two-way Tally **and** BUSY exchange | Most distributors and their CAs use one of them; it is the biggest adoption barrier | 0008 |
| Offline-first, server is the source of truth | Patchy internet in markets and godowns is a key reason people stay on desktop Tally | 0005 |
| One TypeScript monorepo; all business logic in a pure `packages/core` | Server, desktop and phone must compute GST, totals and stock identically | 0001, 0007 |
| Money as integer paise, never floating point | A one-paisa error breaks trust in the books | 0002 |
| UUIDv7 IDs created on the device; per-device invoice number series | Offline records never clash; two offline PCs never issue the same invoice number | 0003, 0006 |
| Posted vouchers are immutable and versioned | Audit trail (an Indian MCA requirement for companies), safe sync | 0004 |
| PostgreSQL on the server, SQLite on devices | Strict consistency centrally, reliable local storage on devices | 0009 |
| **Tally is the referee:** prove the engine by matching real Tally reports to the paisa | Strongest possible correctness test for accounting software | Stage 3 |
| Keyboard-first office UI | Tally users enter hundreds of vouchers a day without a mouse | Stage 5 |
| E-invoice and e-way bill through a licensed GSP, not built directly | Government APIs need a licensed intermediary | Stage 9 |

Also agreed: hosting and data stay in India (DPDP Act); never commit real customer data; GST rules are verified against official sources and checked by a CA before they are coded.

## 4. Where things stand (as of 2026-12-24)

- **Stage 0 (foundation) is done** apart from owner tasks: repo layout, tooling, CI workflow (it will run once the repo is on GitHub), docs, decision records, agent rules and skills.
- **`packages/core` is seeded** as the pattern for all engine code:
  - `money.ts`: the `Paise` type, exact parsing and Indian-style formatting (`₹1,23,456.78`), rounding half away from zero, basis-point percentages, and `allocate` (splits an amount without losing a paisa).
  - `voucher-balance.ts`: `checkBalanced`, the debits-equal-credits check.
  - `result.ts`: the `Result` type for expected failures.
  - 46 tests, including property-based tests (fast-check). One of them caught a real bug while the seed was being written, so trust and extend them.
- **Current stage:** Stage 1, accounting engine. **Next task:** `S1.02` Quantity and Rate types.
- **Not yet verified, on purpose:** every rule in `docs/compliance/gst.md` is marked `UNVERIFIED`, and `docs/integrations/tally.md` and `busy.md` are based on public docs only. Treat them as lists of things to check, not facts.
- The working product name is **Distro** (`@distro/*` packages). "BUSY" is only the repository's name and is a competitor's trademark; never use it as our product name.

## 5. First-session steps (agent)

Do these in order, the first time you run on this machine.

1. **Set up and verify.** Run `bash scripts/setup.sh`. It checks Node, pnpm and git, installs dependencies, turns on the pre-commit hook, and runs `pnpm check`. All 46 tests must pass. If anything fails, fix the environment (not the code) or tell the owner exactly what is missing. Common fixes are in section 9.
2. **Check git.** `git log --oneline` should show the existing history, and `git status` should be clean. If `git config user.name` or `user.email` is not set, ask the owner what to use; do not invent an identity.
3. **Read, in this order:** `docs/VISION.md`, `docs/PLAN.md`, `docs/STATUS.md`, `docs/RULES.md`, `docs/ARCHITECTURE.md`, `docs/DOMAIN.md`, then `docs/stages/STAGE-01-accounting-engine.md` and its "Read first" list. Skim `packages/core/src/` to see the code pattern.
4. **Record the handoff.** On a branch named `s0.14-handoff-verified`: tick `S0.14` in `docs/stages/STAGE-00-foundation.md`, add a log entry at the top of `docs/STATUS.md` (date, machine, Node and pnpm versions, test result, anything you had to fix), commit as `chore: verify handoff on server [S0.14]`, and merge into `main` as section 6 describes.
5. **Report to the owner** in a few lines: setup result, anything that needed fixing, the owner's open tasks from `docs/STATUS.md` (briefly; they don't block Stage 1), and that you are starting `S1.02`.
6. **Start work** with `/next-task`, unless the owner has asked you to wait.

From the second session on, you don't need this file. `CLAUDE.md` (loaded automatically) and `docs/STATUS.md` are enough.

## 6. Working mode until GitHub is connected: local mode

`docs/STATUS.md` says which git mode is active. While it says **local**:

- One branch per checklist item, named after the task (`s1.02-quantity-rate`). Commit messages use Conventional Commits with the task ID: `feat(core): add Quantity type [S1.02]`.
- The **pre-commit hook runs `pnpm check`** on every commit. It stands in for CI until GitHub exists. Never bypass it (`--no-verify` is denied in `.claude/settings.json`).
- When a task is done, `/finish-task` merges the branch into `main` with `git merge --no-ff` (so each task stays visible in history) and deletes the branch. If the owner asks to review before merging, leave the branch unmerged and say so.
- **Never push and never add a remote** until the owner provides the repository. Then follow `docs/runbooks/connect-github.md`, which switches the project to PR mode.

**Backups.** While the code exists only on this server, remind the owner once a week (in your end-of-task report) to keep a copy. This creates a single file holding the full history:

```bash
git bundle create ../distro-backup-$(date +%F).bundle --all
```

## 7. What the owner still has to do

None of these block Stage 1 from starting. The ones marked "soon" take weeks, so the owner should start them early.

| Task | Blocks | When |
|---|---|---|
| S0.07, S0.08: provide the GitHub repo; protect `main` | Nothing yet | When ready |
| S0.09: keep the repo public or make it private | Nothing yet | Before pushing |
| S0.10: choose a product name | Launch | Before Stage 11 |
| S0.11: find a CA reviewer | Stage 1 exit (S1.20) | **Soon** |
| S0.12, S3.02: anonymized Tally exports from a real distributor | Stage 3 | **Soon** |

## 8. Never do these

- Use floating point for money or quantities, or put I/O, `Date.now()` or `Math.random()` in `packages/core`.
- Change or delete posted accounting data; alter by creating a new version.
- Guess a GST, e-invoice, MCA or DPDP rule. Mark it `NEEDS CA REVIEW` and ask the owner.
- Commit real customer data, secrets or credentials. The repository may become public.
- Weaken or delete a test to make it pass, or bypass the pre-commit hook.
- Push, force-push, or rewrite `main`'s history.
- Skip ahead to a later stage without the owner asking.

The full rules, with reasons, are in `docs/RULES.md`. When to stop and ask is in `CLAUDE.md`.

## 9. Troubleshooting setup

| Problem | Fix |
|---|---|
| `node: command not found` or Node older than 22.12 | Install Node 24, for example with nvm: `nvm install 24 && nvm use 24`. CI uses Node 24 (`.nvmrc`). |
| `pnpm: command not found` | `setup.sh` tries `corepack enable`, then `npm install -g pnpm@12.29.0`. If both fail for lack of permission, ask the owner to install pnpm 12. |
| `fatal: detected dubious ownership` | The files are owned by another user (for example unzipped as root). Either `chown -R` the folder to the user running Claude Code, or `git config --global --add safe.directory "$(pwd)"`. Ask the owner which they prefer. |
| `pnpm install --frozen-lockfile` fails | Do not delete or regenerate `pnpm-lock.yaml` silently. Report the error to the owner; usually it means the pnpm major version differs from 12. |
| Pre-commit hook doesn't run | `git config core.hooksPath` must print `.githooks`, and `.githooks/pre-commit` must be executable (`chmod +x .githooks/pre-commit`). Re-running `setup.sh` fixes both. |
| Claude Code keeps asking permission for common commands | Project permissions are in `.claude/settings.json` (shared). Put personal additions in `.claude/settings.local.json`, which git ignores. |

## 10. Map of the files that steer agents

| File | Purpose |
|---|---|
| `CLAUDE.md` | Loaded automatically every session: how to work, rules, when to ask |
| `HANDOFF.md` | This file: first session on a new machine |
| `docs/STATUS.md` | Current stage, next task, git mode, blockers, sign-offs, log |
| `docs/stages/STAGE-NN-*.md` | Checklist and exit criteria for each stage |
| `docs/RULES.md` | Non-negotiable rules with reasons |
| `.claude/rules/*.md` | Extra rules loaded only when working on matching paths |
| `.claude/skills/` | `/next-task`, `/finish-task`, `/new-adr`, `/stage-review` |
| `.claude/settings.json` | Pre-approved commands, and commands that are denied or need asking |
| `docs/runbooks/connect-github.md` | Steps for when the GitHub repository is provided |
