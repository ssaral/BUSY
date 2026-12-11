---
name: next-task
description: Orient in this repository and start the next task from the project plan. Use at the start of a work session, or when asked to continue, pick up, or start the next task. Optionally pass a task ID such as S1.02.
argument-hint: "[task-id]"
---

# Start the next task

Task requested: $ARGUMENTS (if empty, use the "Next task" in `docs/STATUS.md`).

1. **Orient.** Read `docs/STATUS.md`, then the current stage file in `docs/stages/`, then `docs/RULES.md`, then every file in the stage's "Read first" list. Run `git status` and `git log --oneline -10` to see where the code is.
2. **Check it is the right task.**
   - The task must belong to the current stage (or the human explicitly asked for it).
   - Its dependencies (earlier items it needs, and the stage's "Depends on" in `docs/PLAN.md`) must be done.
   - It must not be marked (human). If the next item is a human task, skip to the next agent task and note the blocker.
   - If anything is off, stop and tell the human what you found and what you suggest.
3. **Branch.** Create a branch from an up-to-date `main` named after the task, for example `s1.02-quantity-rate`. If the working tree is dirty, stop and ask.
4. **Plan, briefly.** Write a short plan in the conversation: what files you will add or change, the public API (types and function signatures), the tests you will write (examples and properties), and any rule or GST source involved. If the task needs a design decision, plan an ADR (`/new-adr`). If the task is too big for one pull request, propose splitting it into `S#.##a`, `S#.##b` and update the stage file.
5. **Mark it in progress.** In `docs/STATUS.md`, set "Next task" to this task with "(in progress)".
6. **Do the work,** tests first, following `CLAUDE.md` and the path-scoped rules in `.claude/rules/`. Run `pnpm check` often.
7. When the work is complete, run `/finish-task`.
