# Stage 0: Foundation

**Goal:** a repository that any developer or Claude agent can open and immediately understand what to build, how, and in what order, with tooling that catches mistakes automatically.

## Checklist

- [x] **S0.01** Monorepo with pnpm workspaces, TypeScript (strict), Biome (lint and format), Vitest and fast-check
- [x] **S0.02** CI on every push to `main` and every pull request: lint, typecheck, test
- [x] **S0.03** Docs: vision, plan, architecture, domain glossary, non-negotiable rules, stage checklists, status
- [x] **S0.04** Decision records for the choices already made (see `docs/decisions/`)
- [x] **S0.05** Agent instructions: root `CLAUDE.md`, path-scoped rules in `.claude/rules/`, workflow skills in `.claude/skills/`
- [x] **S0.06** Seed `packages/core` with the money type and the balanced-voucher check, with property tests, as the pattern for later code
- [ ] **S0.07** (human) Push this repository to GitHub (`ssaral/BUSY`) and confirm CI runs green
- [ ] **S0.08** (human) Protect `main` on GitHub: require a pull request and a passing CI check before merging
- [ ] **S0.09** (human) Decide whether the repository should stay public. Public means anyone can read the product's code; most commercial products keep it private
- [ ] **S0.10** (human) Choose a product name (not "BUSY", which is a competitor's trademark) and, later, a license
- [ ] **S0.11** (human) Find a Chartered Accountant willing to review accounting and GST logic (paid, a few hours a month)
- [ ] **S0.12** (human) Line up 2 to 3 friendly distributors as pilot users and ask for anonymized Tally/BUSY exports (see `fixtures/README.md`)

## Exit criteria

- CI is green on `main` on GitHub.
- A fresh Claude Code session, given only "start the next task", reads `CLAUDE.md`, finds the current stage in `docs/STATUS.md` and picks the right task.

## Notes

- S0.11 and S0.12 do not block Stage 1 from starting, but they block Stage 1's exit (CA review) and Stage 3 (real Tally data). Start them now; they take weeks.
