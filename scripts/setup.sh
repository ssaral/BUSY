#!/usr/bin/env bash
# Sets up this repository on a new machine and proves it works. Safe to re-run.
# See HANDOFF.md, section 5.
set -euo pipefail
cd "$(dirname "$0")/.."

ok()   { printf '  ok    %s\n' "$1"; }
warn() { printf '  WARN  %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; exit 1; }

echo "1. Tools"
command -v git >/dev/null || fail "git is not installed."
ok "git $(git --version | awk '{print $3}')"

command -v node >/dev/null || fail "Node.js is not installed. Install Node 24, for example: nvm install 24"
NODE_VERSION="$(node -p 'process.versions.node')"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)?0:1)' \
  || fail "Node $NODE_VERSION is too old. Need 22.12 or newer; 24 is recommended (see .nvmrc)."
ok "node $NODE_VERSION"
[ "${NODE_VERSION%%.*}" = "$(tr -d '[:space:]' < .nvmrc)" ] \
  || warn "CI uses Node $(tr -d '[:space:]' < .nvmrc) (.nvmrc). Node $NODE_VERSION works, but matching CI avoids surprises."

REQUIRED_PNPM="$(node -p 'require("./package.json").packageManager.split("@")[1]')"
if ! command -v pnpm >/dev/null; then
  echo "  pnpm not found; installing pnpm@$REQUIRED_PNPM"
  if ! { command -v corepack >/dev/null && corepack enable && corepack prepare "pnpm@$REQUIRED_PNPM" --activate; }; then
    npm install -g "pnpm@$REQUIRED_PNPM" || fail "Could not install pnpm. Install pnpm $REQUIRED_PNPM and re-run."
  fi
fi
PNPM_VERSION="$(pnpm --version)"
[ "${PNPM_VERSION%%.*}" = "${REQUIRED_PNPM%%.*}" ] \
  || fail "pnpm $PNPM_VERSION found, but major version ${REQUIRED_PNPM%%.*} is required. Run: npm install -g pnpm@$REQUIRED_PNPM"
ok "pnpm $PNPM_VERSION"

echo "2. Git"
[ -d .git ] || fail "No .git folder. Unzip the full handoff package, which includes the history."
git rev-parse HEAD >/dev/null 2>&1 \
  || fail "git cannot read this repository. If it mentions 'dubious ownership', see HANDOFF.md section 9."
ok "history: $(git rev-list --count HEAD) commit(s), on branch $(git branch --show-current)"
if git config user.name >/dev/null && git config user.email >/dev/null; then
  ok "identity: $(git config user.name) <$(git config user.email)>"
else
  warn "git user.name / user.email are not set. Set them before committing:"
  warn "  git config user.name \"Your Name\" && git config user.email \"you@example.com\""
fi
chmod +x .githooks/pre-commit
git config core.hooksPath .githooks
ok "pre-commit hook on (runs pnpm check before every commit)"
if git remote get-url origin >/dev/null 2>&1; then
  ok "remote: $(git remote get-url origin)"
else
  ok "no remote yet: local mode (see docs/runbooks/connect-github.md)"
fi

echo "3. Dependencies"
pnpm install --frozen-lockfile

echo "4. Checks (lint, typecheck, tests)"
pnpm check

echo
echo "Setup complete."
echo "First session on this machine: follow HANDOFF.md section 5. Otherwise run /next-task in Claude Code."
