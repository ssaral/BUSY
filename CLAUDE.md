# Instructions for Claude agents

## What we are building

An offline-first accounting, inventory and field-sales platform for Indian **distributors and wholesalers with multiple godowns and a field sales team**, with two-way data exchange with **Tally** and **BUSY**. Working codename: Distro (packages are `@distro/*`). The repository is named `BUSY`, but BUSY is a competitor's product; never use "BUSY" as our product name in code or UI.

The final goal and the users are described in `docs/VISION.md`. The whole build is mapped in `docs/PLAN.md` as Stages 0 to 11.

**First session on a new machine?** If `S0.14` in `docs/stages/STAGE-00-foundation.md` is not ticked, or the owner mentions a handoff, read `HANDOFF.md` and follow its first-session steps before anything else.

## Start of every session

1. Read `docs/STATUS.md`: it names the current stage and the next task.
2. Read that stage's file in `docs/stages/`, including its "Read first" list.
3. Read `docs/RULES.md` (short, and every rule matters).
4. Then plan the task. The `/next-task` skill does steps 1 to 4 for you.

Never start a task from a later stage than the current one unless the human asks.

## How to work on a task

- **One checklist item per branch.** Branch: `s1.02-quantity-rate`. Commit messages: Conventional Commits with the task ID, for example `feat(core): add Quantity type [S1.02]`.
- **Tests first** for anything in `packages/core`: worked examples plus property-based tests (fast-check) for invariants.
- Keep changes small. If an item is too big for one branch, split it in the stage file into `S1.06a`, `S1.06b` and say so in `STATUS.md`.
- Run `pnpm check` before every commit (the pre-commit hook also runs it). Never commit with failing checks, never bypass the hook (`--no-verify`), and never weaken or delete a test to make it pass; fix the code or ask.
- When done, run `/finish-task`: it updates the stage checklist and `docs/STATUS.md`, commits, and integrates the branch according to the git mode.
- Items marked **(human)** are for the project owner. Do not tick them; list them as blocked in `STATUS.md` when they block you.
- Write a decision record (`/new-adr`) for any design choice someone might later question. Accepted ADRs are not edited; write a new one that supersedes it.

## Git mode

`docs/STATUS.md` ("Now") says which mode is active.

- **Local** (now; no GitHub remote yet): the pre-commit hook stands in for CI. After `/finish-task`, merge the task branch into `main` with `git merge --no-ff` and delete it. Never push or add a remote.
- **PR** (after `docs/runbooks/connect-github.md` has been followed): push the task branch and open a pull request with `.github/pull_request_template.md`; `main` is protected.

Never force-push or rewrite the history of `main` in either mode.

## Non-negotiable rules (full list with reasons: `docs/RULES.md`)

1. **No floating point for money or quantities.** Money is integer paise via `packages/core/src/money.ts`.
2. **Every voucher balances** (debits equal credits).
3. **All business logic lives in `packages/core`**, which is pure: no I/O, no `Date.now()`, no `Math.random()`. Inject `Clock` and `IdGenerator`.
4. **Posted vouchers are immutable.** Alter by creating a new version; cancel by status. Never update or delete posted data.
5. **Stock is computed from movements**, never stored as an editable number. Orders never affect stock or accounts.
6. **UUIDv7 IDs** created where the record is born. Voucher numbers come from per-device series.
7. **Every change is audited**; the audit trail cannot be turned off.
8. **Tenant isolation** on every query (row-level security).
9. **No real customer data, secrets or credentials in git.** Only anonymized fixtures. This repository may be public.
10. **Every GST or legal rule cites an official source** in `docs/compliance/gst.md`. If unsure, mark `NEEDS CA REVIEW` and ask. Never guess tax rules.

## Stop and ask the human when

- A tax, GST, e-invoice, MCA or DPDP rule is unclear, unverified or seems to have changed.
- A change would require breaking a rule above or contradicting a decision record.
- You need real Tally/BUSY data, a paid service, an account signup, or a new heavyweight dependency.
- The current stage's dependencies are not actually done.
- You find anything that looks like real customer data or a secret in the repo.

When asking, say what you found, the options, and your recommendation.

## Commands

```bash
bash scripts/setup.sh                # set up a new machine and verify (safe to re-run)
pnpm install                         # install dependencies
pnpm check                           # lint + typecheck + test (what CI and the pre-commit hook run)
pnpm test                            # all tests
pnpm --filter @distro/core test      # one package
pnpm format                          # auto-fix formatting and import order
```

Node 24 (see `.nvmrc`; 22.12+ works), pnpm 12. Pre-approved, denied and ask-first commands are in `.claude/settings.json`.

## Code conventions

- TypeScript strict. Relative imports include the `.ts` extension. Named exports only.
- In `packages/core`: plain data in, plain data out; no classes with hidden state; `Result` (`packages/core/src/result.ts`) for expected failures, `throw` only for programmer errors.
- Use the domain terms in `docs/DOMAIN.md` for names (`Voucher`, `Ledger`, `Godown`, `Batch`), matching Tally's vocabulary.
- Tests sit next to the code as `*.test.ts`. Test names describe behaviour in plain words.
- File names are kebab-case. Doc comments on every exported function say what it does and any rule it implements.
- Biome enforces formatting and bans `any` and non-null assertions.

## Repository map

```
HANDOFF.md   first session on a new machine
apps/        api, web, desktop, mobile          (placeholders until their stage)
packages/    core (engine), integrations, db, sync, ui
docs/        VISION, PLAN, STATUS, RULES, ARCHITECTURE, DOMAIN, stages/ (checklists),
             decisions/ (ADRs), integrations/, compliance/, runbooks/
fixtures/    anonymized test data only (see fixtures/README.md)
scripts/     setup.sh
.githooks/   pre-commit (runs pnpm check)
.claude/     rules/ (loaded by path), skills/ (/next-task, /finish-task, /new-adr, /stage-review),
             settings.json (permissions)
```

## Definition of done for a task

- Code and tests committed on the task branch and integrated per the git mode; `pnpm check` green.
- Behaviour covered by tests, including property tests for accounting invariants.
- Stage checklist item ticked; `docs/STATUS.md` updated with next task and a short log entry.
- ADR written if a decision was made; `docs/compliance/gst.md` updated if a tax rule was implemented.
- Anything needing human or CA review listed in `STATUS.md`.
