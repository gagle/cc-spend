#!/usr/bin/env bash
# The AAA pelican benchmark: one big prompt (prompt.txt), bare Claude Code against bare Claude Code + /spec.
# Bare = no user CLAUDE.md, settings, hooks, plugins, MCP servers or skills (`--setting-sources project,local
# --strict-mcp-config` in an empty repo); the spec arm adds only the /spec skill (`--add-dir`).
# The spec arm runs as a person would: /spec plans, then each step is a fresh session sent the resume line the last
# one printed (`--next-prompt`), until the spec is done or waits on the user.
# Usage: benchmarks/pelican-aaa/run.sh [runs] [arm…]   (default 1 run, arms bare spec; several $10s per run on Opus)
set -euo pipefail

runs="${1:-1}"
shift || true
if [ $# -gt 0 ]; then arms=("$@"); else arms=(bare spec); fi
here="$(cd "$(dirname "$0")" && pwd)"
cc="node $here/../../bin/cc-spend.js"
prompt="$(cat "$here/prompt.txt")"
name=pelican-aaa
scratch="$HOME/.config/cc-spend/bench/$name/scratch"
work="$HOME/.config/cc-spend/bench/$name/work"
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
check='test -f index.html && grep -q "src/main.js" index.html && [ "$(find src -name "*.js" | wc -l)" -ge 5 ] && node --test'
common=(--model opus --runs "$runs" --warmup 0 --check "$check")

# The last run's project (and spec folder) next to this script, without their git folders.
keep() {
  rm -rf "${here:?}/$1" && mkdir -p "$here/$1/project"
  rsync -a --exclude .git --exclude .tokensave --exclude .code-review-graph "$work/" "$here/$1/project/"
  if [ "$1" = spec ]; then
    rsync -a --exclude .git "$(ls -d "$scratch"/*/ | head -1)" "$here/$1/spec-folder/"
  fi
}

cd "$repo"
spec_dir='"$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)"'
for arm in "${arms[@]}"; do
  case "$arm" in
    bare)
      $cc bench run $name --label bare --prompt "$prompt" --budget 60 "${common[@]}" -- "${bare[@]}"
      keep bare ;;
    spec)
      $cc bench run $name --label spec "${common[@]}" --budget 20 \
        --prompt "/spec $prompt" \
        --next-prompt "node \"$spec_tool\" --spec $spec_dir resume" \
        --until "node \"$spec_tool\" --spec $spec_dir resume | grep -qE '^Spec done|waits on the user|no task can run'" \
        --max-steps 30 --env "SPEC_HOME=$scratch" --env SPEC_AUTO=1 \
        -- "${bare[@]}" --add-dir "$skill"
      keep spec ;;
  esac
done
$cc bench compare $name bare spec || true
