#!/usr/bin/env bash
# Usage: scripts/upload-apk.sh <dev|prod>  — uploads artifacts/volta-<env>.apk to that Convex deployment's storage.
set -euo pipefail
env="${1:?dev|prod}"
apk="artifacts/volta-$env.apk"
[ -f "$apk" ] || { echo "missing $apk"; exit 1; }
if [ "$env" = prod ]; then flag=(--env-file .env.render --prod); else envfile=.env.local; flag=(--env-file .env.local); fi
url=$(npx convex run "${flag[@]}" apkHosting:generateApkUploadUrl '{}' | tr -d '"')
curl -sS -X POST -H "Content-Type: application/vnd.android.package-archive" -T "$apk" "$url"
echo
