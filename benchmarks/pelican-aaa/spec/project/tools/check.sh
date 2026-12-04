#!/usr/bin/env bash
# Usage: tools/check.sh <out.png> [query]   e.g. tools/check.sh /tmp/a.png "?preset=low"
# Serves the repo, renders it in headless Chrome, saves a screenshot, fails on console errors.
set -u
OUT="${1:?usage: tools/check.sh <out.png> [query]}"
QUERY="${2:-}"
BUDGET="${BUDGET:-10000}"
case "$OUT" in /*) ;; *) OUT="$PWD/$OUT" ;; esac
REPO="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PORT=8765
LOG=/tmp/pelican-console.log
PROFILE="$(mktemp -d /tmp/pelican-chrome.XXXXXX)"

cd "$REPO"
python3 -m http.server "$PORT" >/tmp/pelican-http.log 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; rm -rf "$PROFILE"; }
trap cleanup EXIT

for _ in $(seq 1 50); do
  curl -s -o /dev/null "http://localhost:$PORT/" && break
  sleep 0.1
done

rm -f "$OUT"
"$CHROME" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader \
  --enable-logging=stderr --v=0 --virtual-time-budget="$BUDGET" --window-size=1280,720 \
  --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check \
  --screenshot="$OUT" "http://localhost:$PORT/$QUERY" 2>"$LOG" >/dev/null

if [ ! -s "$OUT" ]; then echo "check failed: no screenshot at $OUT"; exit 1; fi

ERRS="$(grep -E 'Uncaught' "$LOG"; grep -E 'CONSOLE' "$LOG" | grep -iE 'error' | grep -E 'localhost|cdn\.jsdelivr')"
if [ -n "$ERRS" ]; then
  echo "check failed: console errors (see $LOG)"
  echo "$ERRS" | head -20
  exit 1
fi
echo "check ok"
