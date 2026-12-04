#!/usr/bin/env bash
# The pelican benchmark: one open-ended prompt, bare Claude Code against bare Claude Code + /spec.
# Bare = no user CLAUDE.md, settings, hooks, plugins, MCP servers or skills (`--setting-sources project,local
# --strict-mcp-config` in an empty repo); the spec arm adds only the /spec skill (`--add-dir`).
# Usage: benchmarks/pelican/run.sh [runs] [arm…]   (default 2, arms bare spec; about $1-3 per run on Opus)
# SPEC_LABEL names the spec arm's label (default spec; spec-v2 = the smaller skill of 2026-12-03).
set -euo pipefail

runs="${1:-2}"
shift || true
if [ $# -gt 0 ]; then arms=("$@"); else arms=(bare spec); fi
spec_label="${SPEC_LABEL:-spec}"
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
keep() { # the last run's page, and for a spec arm its spec folder (without .git)
  rm -rf "${here:?}/$1" && mkdir -p "$here/$1" && cp "$work"/*.html "$here/$1/"
  [ "$1" = bare ] || rsync -a --exclude .git "$(ls -d "$scratch"/*/ | head -1)" "$here/$1/spec-folder/"
}

cd "$repo"
spec_dir='"$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)"'
for arm in "${arms[@]}"; do
  case "$arm" in
    bare)
      $cc bench run pelican --label bare --prompt "$prompt" "${common[@]}" -- "${bare[@]}"
      keep bare ;;
    spec)
      # each step after /spec is a fresh session sent the resume line the last one printed, as a person would
      $cc bench run pelican --label "$spec_label" "${common[@]}" \
        --prompt "/spec $prompt" \
        --next-prompt "node \"$spec_tool\" --spec $spec_dir resume" \
        --until "node \"$spec_tool\" --spec $spec_dir resume | grep -qE '^Spec done|waits on the user|no task can run'" \
        --max-steps 8 --env "SPEC_HOME=$scratch" --env SPEC_AUTO=1 \
        -- "${bare[@]}" --add-dir "$skill"
      keep "$spec_label" ;;
  esac
done
$cc bench compare pelican bare "$spec_label" || true
