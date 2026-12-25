# 0016: Changes that depend on other records take turns

- **Status:** Accepted
- **Date:** 2026-12-25
- **Stage / task:** S4.05, S4.06, S4.10

## Context

Some checks look at records other than the one being saved. Two people acting at the same moment could each pass such a check and together break the rule: bill one delivery note twice, import the same Tally file twice, put two groups inside each other, or remove the last two owners.

## Decision

A change of this kind first locks one row that everyone making the same kind of change must also lock, and only then reads and checks:

| Change | Row that is locked |
| ------ | ------------------ |
| Saving a master, importing from Tally | The company |
| Using, altering or cancelling an order or note | The party |
| Changing a member's role or access | The organisation |

Ordinary vouchers lock only their number series, as before, so daily entry does not wait.

## Alternatives considered

- **The strictest isolation level of PostgreSQL (serializable):** covers every case by itself, but any request may then fail and must be retried, and long reports make that more common.
- **Unique constraints:** cannot express "not more than the note's quantity" or "no loop".

## Consequences

- While a large Tally import runs, nobody else can save masters in that company.
- A new check that looks at other records needs a lock too. `apps/api/src/together.test.ts` tries each case at the same moment on a real PostgreSQL server in CI.
