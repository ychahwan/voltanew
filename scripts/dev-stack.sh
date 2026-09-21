#!/bin/bash
# Volta full dev stack supervisor — one command starts EVERYTHING and keeps
# it alive:
#   • `convex dev`  — OWNS the local backend (3210/3211), pushes functions,
#                     regenerates _generated, watches for changes
#   • Vite          — frontend on 5173
#
# Usage:
#   pnpm dev:stack          # or: bash scripts/dev-stack.sh
#   Ctrl-C stops the whole stack.
#
# Why convex dev owns the backend: the CLI refuses to start when a backend is
# already listening on 3210 ("A local backend is still running…"), so running
# the backend separately just creates a crash-restart loop. If a previous
# crash left an ORPHAN backend behind (convex dev died, its child didn't),
# the supervisor kills the orphan before relaunching convex dev.

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "${Volta_ROOT:-$(dirname "$0")/..}" || exit 1

LOG_DIR="${LOG_DIR:-/tmp}"
CONVEX_LOG="$LOG_DIR/Volta-convex.log"
VITE_LOG="$LOG_DIR/Volta-vite.log"

port_up() {
  curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$1/" --max-time 2 2>/dev/null
}

# Any `convex dev` watcher alive anywhere? (adopt rather than fight it)
any_convex_dev() {
  pgrep -f "node_modules/convex/bin/main.js dev" >/dev/null 2>&1
}

# Kill an orphaned local backend left behind by a dead convex dev.
clear_orphan_backend() {
  if [ "$(port_up 3210)" = "200" ] && ! any_convex_dev; then
    echo "[dev-stack] orphan backend on 3210 (no convex dev) — killing it"
    pkill -9 -f convex-local-backend 2>/dev/null
    for i in $(seq 1 10); do
      [ "$(port_up 3210)" != "200" ] && break
      sleep 1
    done
  fi
}

start_convex_dev() {
  clear_orphan_backend
  echo "[dev-stack] starting convex dev (owns backend)…"
  : >"$CONVEX_LOG"
  nohup /opt/homebrew/bin/node ./node_modules/convex/bin/main.js dev \
    --typecheck disable </dev/null >>"$CONVEX_LOG" 2>&1 &
  CONVEX_PID=$!
  LAST_CONVEX_START=$(date +%s)
}

start_vite() {
  echo "[dev-stack] starting vite…"
  nohup /opt/homebrew/bin/node ./node_modules/vite/bin/vite.js \
    </dev/null >"$VITE_LOG" 2>&1 &
  VITE_PID=$!
}

echo "[dev-stack] Volta dev stack starting (logs: $CONVEX_LOG, $VITE_LOG)"

# Adopt an already-running convex dev (e.g. started manually in a terminal).
if any_convex_dev; then
  CONVEX_PID="$(pgrep -f 'node_modules/convex/bin/main.js dev' | head -1)"
  echo "[dev-stack] adopting existing convex dev (pid $CONVEX_PID)"
else
  start_convex_dev
fi

[ "$(port_up 5173)" = "200" ] && echo "[dev-stack] vite already UP" || start_vite

# ── Supervision loop: never exits; revives whatever dies ────────────────────
# Convex dev gets a 15s minimum lifetime between restarts (backoff) so a
# fundamentally broken push can't produce 10 restarts/second spam.
while true; do
  sleep 5
  now=$(date +%s)

  if ! kill -0 "$CONVEX_PID" 2>/dev/null; then
    if [ $((now - LAST_CONVEX_START)) -lt 15 ]; then
      sleep 10
      continue
    fi
    echo "[dev-stack] $(date '+%H:%M:%S') convex dev DOWN — restarting"
    start_convex_dev
  fi

  if ! kill -0 "$VITE_PID" 2>/dev/null || [ "$(port_up 5173)" != "200" ]; then
    echo "[dev-stack] $(date '+%H:%M:%S') vite DOWN — restarting"
    kill "$VITE_PID" 2>/dev/null
    start_vite
  fi
done
