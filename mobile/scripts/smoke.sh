#!/usr/bin/env bash
# Volta mobile ""� profile smoke tests (adb-based UI automation).
#
# Signs in as each demo profile on the connected emulator and verifies the
# role's home screen + tabs render with real data. Screenshots are written to
# mobile/test-results/smoke/.
#
# Usage:  bash mobile/scripts/smoke.sh            # all profiles
#         bash mobile/scripts/smoke.sh field      # one profile: field|collector|customer|admin
#
# Requires: adb (platform-tools), emulator booted, APK installed
# (applicationId com.volta.mobile), demo data seeded on the Convex deployment.
set -u

PKG="com.volta.mobile"
ADB="$(command -v adb || echo "$HOME/Library/Android/sdk/platform-tools/adb")"
OUT_DIR="$(cd "$(dirname "$0")/.." && pwd)/test-results/smoke"
mkdir -p "$OUT_DIR"

PASS=0
FAIL=0
FAILURES=()

log()  { printf '\n\033[1;36m== %s ==\033[0m\n' "$*"; }
ok()   { printf '  \033[1;32mPASS\033[0m %s\n' "$*"; PASS=$((PASS+1)); }
bad()  { printf '  \033[1;31mFAIL\033[0m %s\n' "$*"; FAIL=$((FAIL+1)); FAILURES+=("$*"); }

# Dump the current UI hierarchy; fill $TXT_CACHE (one text attr per line)
# and $RAW_CACHE (raw xml, newlines injected after every node for grepping).
DUMP_FILE="/sdcard/volta_ui.xml"
TXT_CACHE=$(mktemp)
RAW_CACHE=$(mktemp)
ui_dump() {
  "$ADB" shell uiautomator dump "$DUMP_FILE" >/dev/null 2>&1 || return 1
  "$ADB" shell cat "$DUMP_FILE" > "$RAW_CACHE" 2>/dev/null
  perl -pe 's/><node/>\n<node/g' "$RAW_CACHE" \
    | grep -o 'text="[^"]*"' \
    | sed 's/^text="//; s/"$//' \
    | grep -v '^$' > "$TXT_CACHE"
  return 0
}

have_text() { grep -qF -- "$1" "$TXT_CACHE"; }

# Wait until a text appears (poll UI dumps). Args: text [timeout_s]
wait_text() {
  local want="$1" timeout="${2:-20}" waited=0
  while [ "$waited" -le "$timeout" ]; do
    ui_dump && have_text "$want" && return 0
    sleep 3; waited=$((waited+3))
  done
  return 1
}

# Tap the center of the Nth visible text. Args: text [index-from-top:1]
tap_text() {
  local want="$1" idx="${2:-1}"
  ui_dump || return 1
  local bounds
  bounds=$(grep -F "text=\"$want\"" "$RAW_CACHE" \
    | grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' \
    | sed -n "${idx}p")
  [ -z "$bounds" ] && return 1
  local l t r b
  read -r l t r b <<< "$(echo "$bounds" | perl -ne 'print "$1 $2 $3 $4" if /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/')"
  "$ADB" shell input tap $(( (l + r) / 2 )) $(( (t + b) / 2 ))
}

# Tap the center of the Nth EditText on screen (0-based). Args: index
tap_edittext() {
  local idx=$(( ${1:-0} + 1 ))
  ui_dump || return 1
  local bounds
  bounds=$(grep 'class="android.widget.EditText"' "$RAW_CACHE" \
    | grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' \
    | sed -n "${idx}p")
  [ -z "$bounds" ] && return 1
  local l t r b
  read -r l t r b <<< "$(echo "$bounds" | perl -ne 'print "$1 $2 $3 $4" if /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/')"
  "$ADB" shell input tap $(( (l + r) / 2 )) $(( (t + b) / 2 ))
}

# Type into the focused field, then dismiss the keyboard.
type_text() {
  "$ADB" shell input text "$1"; sleep 1
  "$ADB" shell input keyevent 111; sleep 1   # ESC hides the IME
}

# Close app, wipe state, grant camera, cold start.
fresh_start() {
  "$ADB" shell am force-stop "$PKG" 2>/dev/null
  "$ADB" shell pm clear "$PKG" >/dev/null
  "$ADB" shell pm grant "$PKG" android.permission.CAMERA 2>/dev/null
  "$ADB" shell am start -n "$PKG/.MainActivity" >/dev/null
  sleep 8
}

login() { # phone password
  tap_edittext 0 && sleep 2
  type_text "$1"
  tap_edittext 1 && sleep 2
  type_text "$2"
  tap_text "Sign in" || "$ADB" shell input tap 573 1640
  sleep 10
}

# Sign out via the profile chip menu (chip shows 1-2 uppercase initials).
logout() {
  ui_dump || return 1
  local initials
  initials=$(grep -E '^[A-Z]{1,2}$' "$TXT_CACHE" | head -1)
  if [ -n "$initials" ] && tap_text "$initials"; then
    sleep 2
  else
    return 1
  fi
  if tap_text "Sign out"; then
    return wait_text "Volta" 20
  fi
  return 1
}

shot() { "$ADB" exec-out screencap -p > "$OUT_DIR/$1.png"; echo "  📸 $OUT_DIR/$1.png"; }

check_role() { # name phone password expected_home_text expected_tabs_csv
  local name="$1" phone="$2" pass="$3" home="$4" tabs="$5"
  log "$name ($phone)"
  fresh_start
  login "$phone" "$pass"

  if wait_text "$home" 25; then ok "home screen shows [$home]"; else bad "home screen: [$home] not found"; fi
  shot "${name}-home"

  IFS=',' read -ra TABS <<< "$tabs"
  ui_dump
  local tab
  for tab in "${TABS[@]}"; do
    if have_text "$tab"; then ok "tab [$tab] visible"; else bad "tab [$tab] missing"; fi
  done

  # Role-specific spot checks
  case "$name" in
    field)
      tap_text "Meter scan" && sleep 5
      if wait_text "Open camera" 15; then ok "scan screen ready"; else bad "scan screen did not load"; fi
      shot "${name}-scan" ;;
    collector)
      if wait_text "Record cash payment" 10; then ok "open bills listed"; else bad "no open bills listed"; fi
      tap_text "Record cash payment" && sleep 3
      if wait_text "Amount (USD)" 10; then ok "record-payment modal opens"; else bad "record-payment modal missing"; fi
      tap_text "Cancel" && sleep 2
      shot "${name}-collections" ;;
    customer)
      if wait_text "Outstanding balance" 10; then ok "balance card shown"; else bad "balance card missing"; fi
      shot "${name}-bills" ;;
    admin)
      tap_text "Approvals" && sleep 5
      if wait_text "pending" 15; then ok "approvals queue loads"; else bad "approvals queue missing"; fi
      shot "${name}-approvals" ;;
  esac

  if logout; then ok "signed out"; else bad "sign out via profile chip"; fi
}

main() {
  [ -x "$ADB" ] || { echo "adb not found"; exit 1; }
  "$ADB" get-state >/dev/null 2>&1 || { echo "No emulator/device connected"; exit 1; }

  local which="${1:-all}"
  case "$which" in
    field)     check_role "field"     "+9613111103" "temp-1103-demo" "Tasks"                  "Tasks,Meter scan" ;;
    collector) check_role "collector" "+9613111104" "temp-1104-demo" "Collect"                "Collect,Tasks" ;;
    customer)  check_role "customer"  "+9613111105" "temp-1105-demo" "My bills"               "My bills" ;;
    admin)     check_role "admin"     "+9613111101" "temp-1101-demo" "Tenant admin"           "Home,Tasks,Meter scan,Approvals" ;;
    all)
      check_role "field"     "+9613111103" "temp-1103-demo" "Tasks"        "Tasks,Meter scan"
      check_role "collector" "+9613111104" "temp-1104-demo" "Collect"      "Collect,Tasks"
      check_role "customer"  "+9613111105" "temp-1105-demo" "My bills"     "My bills"
      check_role "admin"     "+9613111101" "temp-1101-demo" "Tenant admin" "Home,Tasks,Meter scan,Approvals"
      ;;
    *) echo "Unknown profile: $which (use field|collector|customer|admin|all)"; exit 2 ;;
  esac

  log "SUMMARY"
  echo "  passed: $PASS  failed: $FAIL"
  if [ "$FAIL" -gt 0 ]; then
    printf '  ""� %s\n' "${FAILURES[@]}"
    exit 1
  fi
  echo "  All smoke tests passed."
}

main "$@"
