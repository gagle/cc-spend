#!/usr/bin/env bash
# The pelican benchmark: one open-ended prompt, bare Claude Code against bare Claude Code + /spec.
# Bare = no user CLAUDE.md, settings, hooks, plugins, MCP servers or skills (`--setting-sources project,local
# --strict-mcp-config` in an empty repo); the spec arm adds only the /spec skill (`--add-dir`).
# Usage: benchmarks/pelican/run.sh [runs]   (default 2; about $1-3 per run on Opus, API-equivalent)
set -euo pipefail

runs="${1:-2}"
here="$(cd "$(dirname "$0")" && pwd)"
cc="node $here/../../bin/cc-spend.js"
prompt="Create an interactive 3D scene of a pelican riding a bicycle using Three.js in a single HTML page, with controls to rotate, zoom, and adjust pedaling speed."
scratch="$HOME/.config/cc-spend/bench/pelican/scratch"
spec_tool="$HOME/.claude/skills/spec/spec-tool.mjs"
[ -f "$spec_tool" ] || { echo "the spec arm needs the /spec skill: run cc-spend init" >&2; exit 1; }

# An empty repo (one empty commit, fixed date): the same start for every run.
repo="$(mktemp -d)/pelican"
git init -q "$repo"
GIT_AUTHOR_DATE=2026-01-01T00:00:00Z GIT_COMMITTER_DATE=2026-01-01T00:00:00Z \
  git -C "$repo" -c user.name=bench -c user.email=bench@localhost commit -q --allow-empty -m empty

# Only the /spec skill, in a folder Claude Code reads skills from with --add-dir.
skill="$(dirname "$repo")/spec-skill"
mkdir -p "$skill/.claude/skills"
cp -R "$HOME/.claude/skills/spec" "$skill/.claude/skills/spec"
rm -rf "$skill/.claude/skills/spec/.state"

bare=(--setting-sources project,local --strict-mcp-config --permission-mode bypassPermissions)
check='f=$(ls *.html | head -1) && grep -qi three "$f"'
common=(--model opus --runs "$runs" --warmup 0 --budget 5 --check "$check")

work="$HOME/.config/cc-spend/bench/pelican/work"
keep() { rm -rf "${here:?}/$1" && mkdir -p "$here/$1" && cp "$work"/*.html "$here/$1/"; } # last run's page

cd "$repo"
$cc bench run pelican --label bare --prompt "$prompt" "${common[@]}" -- "${bare[@]}"
keep bare
$cc bench run pelican --label spec "${common[@]}" \
  --prompt "/spec $prompt" \
  --prompt "Follow the main.md of the only spec folder under $scratch: run the next task on this session model (benchmark: no model switch), then stop." \
  --until "node \"$spec_tool\" --spec \"\$(ls -d \"\$CC_SPEND_BENCH_SCRATCH\"/*/ | head -1)\" resume | grep -q '^Spec done'" \
  --max-steps 8 --env "SPEC_HOME=$scratch" \
  -- "${bare[@]}" --add-dir "$skill"
keep spec
$cc bench compare pelican bare spec
