# 0004: Posted vouchers are immutable and versioned

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S1.10, S4.04

## Context

Accountants alter and cancel vouchers all the time. But silently editing history breaks audits, makes offline sync dangerous (which edit wins?), and India's MCA rules require company accounting software to keep an edit log that cannot be disabled.

## Decision

- Voucher lifecycle: `draft -> provisional -> posted -> cancelled`.
- Once posted, a voucher's stored rows are never updated or deleted. An alteration creates a new **version**; the latest version is the one that counts in reports; earlier versions remain readable.
- Cancellation is recorded as a new version with status `cancelled`; the voucher number is kept and never reused.
- The database enforces this (privileges and triggers in S4.04), not only the application.
- Every version records who made it, on which device, and when.

## Alternatives considered

- **Update in place plus a separate audit log:** two sources of truth that can disagree; easy to bypass.
- **Full event sourcing for everything:** more machinery than we need; versioned rows give most of the benefit.

## Consequences

- Reports must always read the latest non-superseded version (a view or query helper does this).
- Storage grows with alterations; acceptable for SME volumes.
- The audit trail comes almost for free.
