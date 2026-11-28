#!/bin/sh
set -eu

if [ -z "${CAMPUS_PUBLIC_URL:-}" ] && [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then
  export CAMPUS_PUBLIC_URL="https://$RAILWAY_PUBLIC_DOMAIN"
fi
if [ -z "${CAMPUS_SQLITE_PATH:-}" ]; then
  export CAMPUS_SQLITE_PATH="${RAILWAY_VOLUME_MOUNT_PATH:-/home/campus}/campus.sqlite3"
fi
if [ "${CAMPUS_MODE:-prototype}" = prototype ] && [ -z "${CAMPUS_DEMO_SESSIONS_DIR:-}" ]; then
  export CAMPUS_DEMO_SESSIONS_DIR="$(dirname "$CAMPUS_SQLITE_PATH")/demo-sessions"
fi
if [ "$(id -u)" = 0 ]; then
  data_dir=$(dirname "$CAMPUS_SQLITE_PATH")
  mkdir -p "$data_dir"
  chown campus "$data_dir"
  exec setpriv --reuid campus --regid campus --init-groups sh "$0" "$@"
fi
exec python -m uvicorn campus.main:app --host 0.0.0.0 --port "${PORT:-8080}" --no-access-log
