# Stage 0: Foundation

**Goal:** a repository that any developer or Claude agent can open and immediately understand what to build, how, and in what order, with tooling that catches mistakes automatically.

## Checklist

- [x] **S0.01** Monorepo with pnpm workspaces, TypeScript (strict), Biome (lint and format), Vitest and fast-check
- [x] **S0.02** CI on every push to `main` and every pull request: lint, typecheck, test
- [x] **S0.03** Docs: vision, plan, architecture, domain glossary, non-negotiable rules, stage checklists, status
- [x] **S0.04** Decision records for the choices already made (see `docs/decisions/`)
- [x] **S0.05** Agent instructions: root `CLAUDE.md`, path-scoped rules in `.claude/rules/`, workflow skills in `.claude/skills/`
- [x] **S0.06** Seed `packages/core` with the money type and the balanced-voucher check, with property tests, as the pattern for later code
- [ ] **S0.07** (human, then agent) Owner provides the GitHub repository; the agent pushes it and confirms CI runs green, following `docs/runbooks/connect-github.md`. Not needed yet: until then the project runs in local mode
- [ ] **S0.08** (human) Protect `main` on GitHub: require a pull request and a passing CI check before merging
- [ ] **S0.09** (human) Decide whether the repository should stay public. Public means anyone can read the product's code; most commercial products keep it private
- [ ] **S0.10** (human) Choose a product name (not "BUSY", which is a competitor's trademark) and, later, a license
- [ ] **S0.11** (human) Find a Chartered Accountant willing to review accounting and GST logic (paid, a few hours a month)
- [ ] **S0.12** (human) Line up 2 to 3 friendly distributors as pilot users and ask for anonymized Tally/BUSY exports (see `fixtures/README.md`)
- [x] **S0.13** Handoff package for Claude Code on the owner's server: `HANDOFF.md`, `scripts/setup.sh`, pre-commit hook in `.githooks/`, permissions in `.claude/settings.json`, local git mode, `docs/runbooks/connect-github.md`
- [x] **S0.14** First session on the owner's server: `scripts/setup.sh` passes, git identity set, handoff recorded in `docs/STATUS.md` (see `HANDOFF.md` section 5)

## Exit criteria

- S0.14 done: the project is set up and verified on the owner's server.
- A fresh Claude Code session, given only "start the next task", reads `CLAUDE.md`, finds the current stage in `docs/STATUS.md` and picks the right task.
- CI is green on `main` on GitHub. This waits for S0.07 and does not hold up Stage 1; the pre-commit hook stands in for CI until then.

## Notes

- S0.11 and S0.12 do not block Stage 1 from starting, but they block Stage 1's exit (CA review) and Stage 3 (real Tally data). Start them now; they take weeks.
