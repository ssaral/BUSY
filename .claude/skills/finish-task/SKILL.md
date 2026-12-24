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
4. **Commit** on the task branch with a Conventional Commit message including the task ID, for example `feat(core): add Quantity and Rate types [S1.02]`. The pre-commit hook runs `pnpm check`; if it fails, fix the problem. Never use `--no-verify`.
5. **Integrate**, following the git mode in `docs/STATUS.md`:
   - **Local mode:** `git switch main`, `git merge --no-ff <task-branch>` (keep the default merge message), run `pnpm check` on `main`, then `git branch -d <task-branch>`. Do not push. If the owner asked to review before merging, leave the branch unmerged and say so.
   - **PR mode:** push the branch and open a pull request with `gh pr create`, filling in `.github/pull_request_template.md`. Merge only if the owner has said agents may merge after CI is green.
6. **Report** to the owner in a few lines: what was done, what to review, anything needing a human or CA, and the next task. In local mode, once a week, remind the owner to back up (`HANDOFF.md` section 6).
