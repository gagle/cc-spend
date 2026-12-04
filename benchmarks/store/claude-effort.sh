#!/usr/bin/env bash
# The spec arms' claude (bench run --claude). Before each session it runs $BENCH_WAIT when set (a command that
# returns once the usage window has room, so a long run pauses at the limit instead of failing). A session whose
# prompt is not the /spec plan runs at --effort $TASK_EFFORT when set (spec-low: plan on Opus medium, every task on
# Opus low). The prompt arrives on stdin.
set -euo pipefail
real="${REAL_CLAUDE:?set REAL_CLAUDE to the claude binary}"
case " $* " in *" -p "*) ;; *) exec "$real" "$@" ;; esac # --version and the like
prompt="$(cat)"
if [ -n "${BENCH_WAIT:-}" ]; then bash -c "$BENCH_WAIT" >&2; fi
effort=()
if [ -n "${TASK_EFFORT:-}" ] && [[ "$prompt" != /spec* ]]; then effort=(--effort "$TASK_EFFORT"); fi
printf '%s' "$prompt" | "$real" "$@" ${effort[@]+"${effort[@]}"}
