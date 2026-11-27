#!/bin/sh
set -eu

if [ -z "${CAMPUS_PUBLIC_URL:-}" ] && [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then
  export CAMPUS_PUBLIC_URL="https://$RAILWAY_PUBLIC_DOMAIN"
fi
if [ -z "${CAMPUS_SQLITE_PATH:-}" ]; then
  export CAMPUS_SQLITE_PATH="${RAILWAY_VOLUME_MOUNT_PATH:-/home/campus}/campus.sqlite3"
fi
exec python -m uvicorn campus.main:app --host 0.0.0.0 --port "${PORT:-8080}" --no-access-log
