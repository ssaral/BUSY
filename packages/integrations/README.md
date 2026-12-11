# @distro/integrations

**Status:** not started. Built in Stage 3 (Tally) and Stage 10 (BUSY) (see `docs/PLAN.md`).

Pure translators between our domain model and Tally XML / BUSY XML, plus the Tally HTTP client used by the desktop bridge. Read `docs/integrations/tally.md` and `docs/integrations/busy.md` first.

**Planned stack:** fast-xml-parser or similar (confirm with an ADR at the start of Stage 3).

When this stage starts, create `package.json`, `tsconfig.json` (extending `../../tsconfig.base.json`) and `src/`, following `packages/core` as the pattern.
