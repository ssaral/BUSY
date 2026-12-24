---
paths:
  - "docs/**"
  - "CLAUDE.md"
---

# Rules for editing docs

- `docs/STATUS.md`: keep "Now" accurate; add log entries at the top, five lines at most each; move resolved blockers out of the blocked table.
- Stage files: tick `[x]` only when the item's code is done with tests and `pnpm check` passes (in PR mode, CI must also be green). Never tick items marked (human). You may split an item into `S1.06a`, `S1.06b`; do not renumber existing IDs.
- Accepted decision records in `docs/decisions/` are never rewritten. Write a new ADR and set the old one's status to "Superseded by NNNN".
- `docs/compliance/gst.md`: every rule has an ID, an official source and a checked-on date. Unverified rules stay marked `UNVERIFIED`.
- Keep `CLAUDE.md` under 200 lines. Put detail in `docs/` or `.claude/rules/` instead.
- Write in plain English. Short sentences. Explain Indian accounting terms the first time or link `docs/DOMAIN.md`.
