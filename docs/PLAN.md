# Master plan

This is the map of the whole build. Read `VISION.md` for the goal, `ARCHITECTURE.md` for how the pieces fit, and `STATUS.md` for where we are right now. Each stage has its own file in `stages/` with a detailed checklist and exit criteria.

## Principles that shape the order

1. **Correctness before features.** The accounting and inventory engine (`packages/core`) is built first, as pure functions with heavy tests, because everything else depends on it.
2. **Tally is the referee.** As soon as the engine exists, we import real Tally data and prove our reports match Tally's to the paisa. That test protects us for the rest of the project.
3. **Usable slices.** From Stage 5 onwards, every stage ends with something a pilot user can try.
4. **Offline is designed in from day one, built in Stage 6.** The decisions that make offline possible (UUIDs created on the device, append-only vouchers, per-device invoice series, integer money) are in the engine from Stage 1, so nothing needs rewriting later.
5. **Compliance is continuous.** Tax calculation lives in the engine (Stage 1). Government integrations (e-invoice, e-way bill, returns) come in Stage 9 through a licensed GSP. GST rules change often, so every rule is written down and reviewed by a CA.

## Stages

| #   | Stage                                                                           | Main output                                                             | Depends on | Milestone                |
| --- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------- | ------------------------ |
| 0   | [Foundation](stages/STAGE-00-foundation.md)                                     | Repo, tooling, CI, docs, agent instructions                             | none       |                          |
| 1   | [Accounting engine](stages/STAGE-01-accounting-engine.md)                       | Masters, vouchers, GST calculation, bill-wise, financial reports        | 0          |                          |
| 2   | [Inventory and distribution engine](stages/STAGE-02-inventory-engine.md)        | Items, godowns, batches, stock vouchers, valuation, orders, price lists | 1          |                          |
| 3   | [Tally translators and reconciliation](stages/STAGE-03-tally-integration.md)    | Tally XML import/export, reconciliation harness                         | 2          | **M1 engine proven**     |
| 4   | [Database and API](stages/STAGE-04-database-api.md)                             | PostgreSQL schema, multi-tenant API, auth, roles, audit trail           | 3          |                          |
| 5   | [Office web app](stages/STAGE-05-web-app.md)                                    | Keyboard-first UI for masters, vouchers, reports, printing              | 4          | **M2 online pilot**      |
| 6   | [Sync engine](stages/STAGE-06-sync-engine.md)                                   | Offline sync protocol, device registration, conflict handling           | 4          |                          |
| 7   | [Desktop app and live Tally bridge](stages/STAGE-07-desktop-app.md)             | Tauri app with local SQLite, offline work, live Tally sync              | 5, 6       |                          |
| 8   | [Field sales mobile app](stages/STAGE-08-mobile-app.md)                         | Offline order booking, stock lookup, collections, outstanding           | 6          | **M3 offline and field** |
| 9   | [GST compliance and government integrations](stages/STAGE-09-gst-compliance.md) | E-invoice, e-way bill, GSTR-1, 3B, 2B reconciliation via GSP            | 5          | **M4 compliance**        |
| 10  | [BUSY translators](stages/STAGE-10-busy-integration.md)                         | BUSY XML import/export, migration wizard                                | 3, 4       |                          |
| 11  | [Pilot hardening and launch](stages/STAGE-11-launch.md)                         | Production infra, security, DPDP, onboarding, billing, pilots           | all        | **M5 launch**            |

### Parallel tracks

Stages 0 to 5 run in order. After Stage 5, work can split:

```mermaid
flowchart LR
  S0[0 Foundation] --> S1[1 Accounting] --> S2[2 Inventory] --> S3[3 Tally] --> S4[4 DB and API] --> S5[5 Web app]
  S4 --> S6[6 Sync engine]
  S5 --> S7[7 Desktop]
  S6 --> S7
  S6 --> S8[8 Mobile]
  S5 --> S9[9 GST compliance]
  S4 --> S10[10 BUSY]
  S7 --> S11[11 Launch]
  S8 --> S11
  S9 --> S11
  S10 --> S11
```

A solo developer should still do one stage at a time. Parallel tracks matter only if more people (or several agents with separate branches) join.

## How work is tracked

- **Task IDs.** Every checklist item has an ID like `S1.06` (stage 1, item 6). Branches, commits and (later) pull requests reference it: branch `s1.06-ledger-master`, commit `feat(core): ledger master [S1.06]`.
- **Checklists.** Each stage file has a checklist. Tick an item (`[x]`) only when its code is done with tests and `pnpm check` passes (in PR mode, CI must also be green). The git mode is in `STATUS.md`. Items marked **(human)** need the project owner: real data, a CA's review, a purchase, an account signup or a decision.
- **Status.** `STATUS.md` says which stage and task are current, what is blocked, and keeps a short log of each work session.
- **Decisions.** Any design decision that someone might later question gets a short record in `decisions/` (see `decisions/0000-template.md`).
- **Exit criteria.** A stage is done only when every exit criterion in its file is met, not just when the checklist is ticked.

## Open decisions

These are deliberately left open until the stage that needs them, so they are made with real information. Each becomes an ADR when decided.

| Decision                                             | Proposed default                                           | Decide in     |
| ---------------------------------------------------- | ---------------------------------------------------------- | ------------- |
| XML library for Tally/BUSY                           | fast-xml-parser                                            | Decided: ADR 0011 |
| API framework                                        | Fastify + Zod                                              | Decided: ADR 0012 |
| Database access                                      | Drizzle ORM or Kysely, SQL migrations                      | Decided: ADR 0012 |
| Auth approach (passwords, OTP, sessions vs tokens)   | Phone/email OTP + server sessions; device tokens for apps  | S4.06         |
| Hosting and managed Postgres (India region)          | AWS Mumbai or GCP Mumbai, managed Postgres                 | S4.12         |
| UI stack                                             | React + Vite + TanStack Router/Query                       | Decided: ADR 0013 |
| Sync: build vs adopt (PowerSync, ElectricSQL, other) | Evaluate both; build only if neither fits accounting rules | S6.01         |
| GSP / ASP partner for e-invoice, e-way bill, returns | Compare 2 to 3 providers on price, API quality, sandbox    | S9.01         |
| Product name                                         | Not BUSY (competitor's trademark)                          | S0.07 (human) |

## Risks to watch

| Risk                                          | Mitigation                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GST and MCA rules change, or we misread them  | Every rule in `compliance/gst.md` with its source; CA reviews before release; compliance logic isolated so it is easy to update |
| Offline sync corrupts books                   | Append-only vouchers, server as source of truth, provisional state until accepted, chaos tests in S6                            |
| Tally/BUSY formats differ from what we expect | Build only from real sample files; golden-file tests; reconciliation harness                                                    |
| Scope creep to "every business"               | `VISION.md` non-goals; new segments only after M5                                                                               |
| Slow data entry kills adoption                | Keyboard-first from S5.03; usability test with a real accountant before M2                                                      |
| Data breach or loss                           | No customer data in git, India-region hosting, RLS tenant isolation, encrypted backups with restore drills                      |
