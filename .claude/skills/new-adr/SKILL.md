---
name: new-adr
description: Write an architecture decision record in docs/decisions. Use when making or changing a design decision that someone might later question, such as choosing a library, a data model, a protocol, or a rule interpretation.
argument-hint: "[short title]"
---

# Write a decision record

Title: $ARGUMENTS

1. List `docs/decisions/` and take the next number (four digits).
2. Copy `docs/decisions/0000-template.md` to `docs/decisions/NNNN-short-kebab-title.md` and fill in every section: context with facts and sources, the decision stated plainly, at least two real alternatives with why not, and consequences including what we must now be careful about.
3. Status is "Accepted" if the human agreed or the stage file says the agent decides; otherwise "Proposed", and ask the human to confirm.
4. If it replaces an earlier decision, set the old record's status to "Superseded by NNNN" (change nothing else in it).
5. If the decision closes a row in "Open decisions" in `docs/PLAN.md`, update that row with the ADR number. Add it to the table in `docs/ARCHITECTURE.md` if it is architectural.
