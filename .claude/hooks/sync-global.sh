#!/usr/bin/env bash
# Stop hook: when the CLI's sources changed since the last sync, build dist/ and refresh the statusline, so the
# linked global `cc-spend` (terminal, statusline, hooks) runs the current code. A type error keeps the last build.
set -uo pipefail

payload="$(cat 2>/dev/null || true)"
root="${CLAUDE_PROJECT_DIR:-}"
[ -n "$root" ] || root="$(git rev-parse --show-toplevel 2>/dev/null || true)"
[ -n "$root" ] || exit 0
cd "$root" || exit 0
# A worktree (.git is a file there) is not what the global command links to.
[ -d .git ] && [ -x node_modules/.bin/tsc ] || exit 0

stamp=node_modules/.cache/cc-spend-synced
if [ -e "$stamp" ] && [ -e dist/index.js ] &&
  [ -z "$(find src assets bin package.json tsconfig.json tsconfig.build.json -newer "$stamp" -print -quit)" ]; then
  exit 0
fi

mkdir -p "$(dirname "$stamp")"
touch "$stamp.next" # before the build: an edit made during it counts as newer
if ! errors="$(node_modules/.bin/tsc -p tsconfig.build.json --noEmitOnError 2>&1)"; then
  # Block once; when Claude is already continuing because of a Stop hook, let it end.
  [ "$(printf '%s' "$payload" | jq -r '.stop_hook_active // false' 2>/dev/null)" = true ] && exit 0
  printf 'cc-spend does not build, so the global command still runs the last good build:\n%s\n' "$errors" >&2
  exit 2
fi

if ! [ "$(command -v cc-spend)" -ef bin/cc-spend.js ]; then
  echo '{"systemMessage":"cc-spend: the global command is not linked to this repo. Run `npm link` here once."}'
  exit 0
fi
if ! failed="$(node bin/cc-spend.js statusline 2>&1)"; then
  printf '%s' "$failed" | jq -Rs '{systemMessage: ("cc-spend statusline failed: " + .)}'
  exit 0
fi
mv "$stamp.next" "$stamp"
