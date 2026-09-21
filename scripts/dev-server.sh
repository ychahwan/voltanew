#!/bin/bash
# Volta dev stack launcher — starts Convex local backend + Vite, waits for both.
# Usage: bash scripts/dev-server.sh
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd /Users/ychahwan/Documents/voltanew || exit 1

port_up() {
  curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$1/" --max-time 2 2>/dev/null
}

# 1. Convex local backend + dev process (pushes functions, keeps codegen fresh)
if [ "$(port_up 3210)" != "200" ]; then
  echo "[dev-server] starting convex dev..."
  nohup /opt/homebrew/bin/node ./node_modules/convex/bin/main.js dev </dev/null >/tmp/Volta-convex.log 2>&1 &
  disown
  for i in $(seq 1 60); do
    [ "$(port_up 3210)" = "200" ] && { echo "[dev-server] convex backend UP"; break; }
    sleep 1
  done
else
  echo "[dev-server] convex backend already UP"
fi

# 2. Vite dev server
if [ "$(port_up 5173)" != "200" ]; then
  echo "[dev-server] starting vite..."
  nohup /opt/homebrew/bin/node ./node_modules/vite/bin/vite.js </dev/null >/tmp/Volta-vite.log 2>&1 &
  disown
  for i in $(seq 1 40); do
    [ "$(port_up 5173)" = "200" ] && { echo "[dev-server] vite UP"; break; }
    sleep 1
  done
else
  echo "[dev-server] vite already UP"
fi

echo "[dev-server] status: convex=$(port_up 3210) vite=$(port_up 5173)"
