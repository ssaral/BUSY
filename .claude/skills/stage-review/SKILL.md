---
name: stage-review
description: Review whether the current stage of the project plan is really complete, checking every exit criterion against the code, tests and docs. Use before moving to the next stage, or when asked how far along a stage is.
argument-hint: "[stage-number]"
---

# Review a stage

Stage: $ARGUMENTS (if empty, the current stage in `docs/STATUS.md`).

1. Read the stage file and `docs/PLAN.md`.
2. For every checklist item ticked `[x]`, find the code and tests that implement it. Note any item that is ticked but missing, partial or untested.
3. For every exit criterion, check it concretely: run `pnpm check`, run the relevant tests, count property-test runs, check `docs/STATUS.md` Sign-offs for required human reviews.
4. Check docs are current: ADRs for decisions made, `docs/compliance/gst.md` for rules used, integration docs for formats used, `docs/ARCHITECTURE.md` if the structure changed.
5. Report a short table: item or criterion, status (done, partial, missing, waiting on human), evidence (file or test), and what to do next.
6. Do not tick or untick anything yourself in this skill; propose the changes and let the human or `/finish-task` make them.
7. If everything is met, say so and recommend updating `docs/STATUS.md` to the next stage.
