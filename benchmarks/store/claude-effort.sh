#!/usr/bin/env bash
# The spec-low arm's claude: a session whose prompt is not the /spec plan runs at --effort $TASK_EFFORT (low), as a
# person who plans on Opus medium and then runs every task on Opus low. The prompt arrives on stdin (bench run).
set -euo pipefail
real="${REAL_CLAUDE:?set REAL_CLAUDE to the claude binary}"
case " $* " in *" -p "*) ;; *) exec "$real" "$@" ;; esac # --version and the like
prompt="$(cat)"
effort=(--effort "${TASK_EFFORT:-low}")
[[ "$prompt" == /spec* ]] && effort=()
printf '%s' "$prompt" | "$real" "$@" ${effort[@]+"${effort[@]}"}
