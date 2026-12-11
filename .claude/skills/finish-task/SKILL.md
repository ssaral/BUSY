---
name: finish-task
description: Verify, record and commit a completed task from the project plan. Use when the code for a checklist item is done, before committing or opening a pull request.
argument-hint: "[task-id]"
---

# Finish the current task

Task: $ARGUMENTS (if empty, the task marked in progress in `docs/STATUS.md`).

1. **Verify.** Run `pnpm check`. If anything fails, fix it; never weaken or delete tests to pass. Re-read the task's checklist line and the stage's rules: is every part of the item actually done and tested? If not, either finish it or split the item (`S#.##a`/`S#.##b`) and finish only the part that is done.
2. **Self-review the diff** (`git diff main...HEAD` plus uncommitted changes) against `docs/RULES.md`. Check especially: no floating point on money or quantities, no I/O or clock/random calls in `packages/core`, no mutation of posted data, no real data or secrets, every exported function documented.
3. **Record.**
   - Tick the item `[x]` in its stage file.
   - Update `docs/STATUS.md`: set "Next task" to the next unticked agent task in the stage (or the first task of the next stage if this stage's exit criteria are all met; otherwise say what remains); update the blocked table; add a log entry at the top (date, task ID, what changed, anything learned, anything needing human or CA review). Keep it to five lines.
   - If a decision was made, make sure an ADR exists (`/new-adr`).
   - If a GST or legal rule was implemented, make sure `docs/compliance/gst.md` has it with its source and status.
4. **Commit** with a Conventional Commit message including the task ID, for example `feat(core): add Quantity and Rate types [S1.02]`. Run `pnpm check` once more before committing.
5. **Push and open a pull request** if a remote is configured and the GitHub CLI is available, using `.github/pull_request_template.md`. If not, say the branch is ready to push.
6. **Report** to the human in a few lines: what was done, what to review, and the next task.
