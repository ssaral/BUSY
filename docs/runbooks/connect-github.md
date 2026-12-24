# Connect the GitHub repository

Use this when the owner provides the GitHub repository. Until then the project runs in **local mode** (see `docs/STATUS.md` and `HANDOFF.md` section 6). This is task `S0.07`.

## Before pushing

1. **Confirm with the owner:** the repository URL; whether it is public or private (`S0.09`; public means anyone can read all code and its full history); and that this server can push to it (`gh auth status`, an SSH key, or a token the owner sets up). Never ask the owner to paste a token into the chat.
2. **Check the history for anything that must not be published.** Pushing publishes every commit ever made, not just the current files.
   - `git log --all --stat` and look for unexpected files.
   - `git grep -nE '[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]' $(git rev-list --all)` (GSTIN-shaped strings). Every hit must be a documented fake.
   - Make sure no `.env`, key, certificate or real Tally/BUSY export was ever committed.
   - If anything is found, stop and tell the owner. Removing it from history needs their decision.
3. **Check the GitHub repository is empty.** If GitHub created a README or license there, the histories differ: stop and ask the owner how to combine them. Never force-push.

## Push

```bash
git switch main
pnpm check
git remote add origin <URL from the owner>
git push -u origin main
```

Push other branches only if the owner asks.

## After pushing

1. **CI:** the `CI` workflow (`.github/workflows/ci.yml`) runs on every push to `main`. Confirm it is green with `gh run list --limit 1` or in the repository's Actions tab. If it fails on GitHub but passes locally, compare Node versions first (CI uses `.nvmrc`).
2. **Owner, `S0.08`:** protect `main` in the repository settings: require a pull request and the passing `Lint, typecheck and test` check before merging.
3. **Switch to PR mode:** in `docs/STATUS.md`, change "Git mode" to `PR`. From then on, `/finish-task` pushes the task branch and opens a pull request using `.github/pull_request_template.md`, instead of merging locally. Keep the pre-commit hook on; it saves CI round trips.
4. **Record:** tick `S0.07` in `docs/stages/STAGE-00-foundation.md` and add a log entry to `docs/STATUS.md` with the repository URL and the first green CI run.
