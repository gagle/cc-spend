#!/usr/bin/env bash
# The store benchmark: one big pure-code prompt (prompt.txt, microservices + web app + docker), bare Claude Code
# against bare Claude Code + /spec, and /spec planned on Opus medium with every task on Opus low (spec-low).
# Bare = no user CLAUDE.md, settings, hooks, plugins, MCP servers or skills (`--setting-sources project,local
# --strict-mcp-config` in an empty repo); the spec arm adds only the /spec skill (`--add-dir`).
# The spec arms run as a person would: /spec plans (and, spec only, goes on into the tasks), then each step is a fresh
# session sent the resume line the last one printed (`--next-prompt`), until the spec is done or waits on the user.
# BENCH_WAIT="<cmd>": run before each spec session (wait for usage-window room).
# Usage: benchmarks/store/run.sh [runs] [arm…]   (default 1 run, arms bare spec spec-low; $10s per run on Opus)
set -euo pipefail

runs="${1:-1}"
shift || true
if [ $# -gt 0 ]; then arms=("$@"); else arms=(bare spec spec-low); fi
here="$(cd "$(dirname "$0")" && pwd)"
cc="node $here/../../bin/cc-spend.js"
prompt="$(cat "$here/prompt.txt")"
name=store
scratch="$HOME/.config/cc-spend/bench/$name/scratch"
work="$HOME/.config/cc-spend/bench/$name/work"
spec_tool="$HOME/.claude/skills/spec/spec-tool.mjs"
[ -f "$spec_tool" ] || { echo "the spec arm needs the /spec skill: run cc-spend init" >&2; exit 1; }

# An empty repo (one empty commit, fixed date): the same start for every run.
repo="$(mktemp -d)/store"
git init -q "$repo"
GIT_AUTHOR_DATE=2026-01-01T00:00:00Z GIT_COMMITTER_DATE=2026-01-01T00:00:00Z \
  git -C "$repo" -c user.name=bench -c user.email=bench@localhost commit -q --allow-empty -m empty

# Only the /spec skill, in a folder Claude Code reads skills from with --add-dir.
skill="$(dirname "$repo")/spec-skill"
mkdir -p "$skill/.claude/skills"
cp -R "$HOME/.claude/skills/spec" "$skill/.claude/skills/spec"
rm -rf "$skill/.claude/skills/spec/.state"

bare=(--setting-sources project,local --strict-mcp-config --permission-mode bypassPermissions)
# Counted only when it builds and every test passes; docker compose config needs the docker CLI, not a daemon.
check='[ "$(ls -d services/*/ | wc -l)" -ge 8 ] && test -f web/package.json && test -f docs/openapi.yaml && docker compose config -q && npm install --no-audit --no-fund >/dev/null && npm test && npm run build'
common=(--model opus --runs "$runs" --warmup 0 --check "$check")

# The last run's project (and spec folder) next to this script, without their git folders.
keep() {
  rm -rf "${here:?}/$1" && mkdir -p "$here/$1/project"
  rsync -a --exclude .git --exclude .tokensave --exclude .code-review-graph --exclude node_modules --exclude dist \
    "$work/" "$here/$1/project/"
  if [ "$1" != bare ]; then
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
    spec | spec-low)
      # spec: /spec plans and goes on into the tasks; spec-low: /spec --plan-only, then every task on --effort low
      flag="" && extra=(--claude "$here/claude-effort.sh" --env "REAL_CLAUDE=$(command -v claude)")
      [ -n "${BENCH_WAIT:-}" ] && extra+=(--env "BENCH_WAIT=$BENCH_WAIT")
      [ "$arm" = spec-low ] && flag="--plan-only " && extra+=(--env TASK_EFFORT=low)
      $cc bench run $name --label "$arm" "${common[@]}" --budget 40 "${extra[@]}" \
        --prompt "/spec $flag$prompt" \
        --next-prompt "node \"$spec_tool\" --spec $spec_dir resume" \
        --until "node \"$spec_tool\" --spec $spec_dir resume | grep -qE '^Spec done|waits on the user|no task can run'" \
        --max-steps 30 --env "SPEC_HOME=$scratch" --env SPEC_AUTO=1 \
        -- "${bare[@]}" --add-dir "$skill"
      keep "$arm" ;;
  esac
done
$cc bench compare $name bare spec || true
$cc bench compare $name spec spec-low || true
