#!/bin/sh
set -eu
password="$(cat /run/secrets/db_password)"
case "$password" in *[!a-f0-9]*|'') echo 'Invalid database secret' >&2; exit 1;; esac
export DATABASE_URL="postgresql://seventv:${password}@db:5432/seventv"
unset password
if [ "${1:-}" = '--health' ]; then
  exec node /app/backend/sigma/worker-main.cjs --check
fi
node /app/backend/db/migrate.cjs
exec node "${1:-/app/backend/server.cjs}"
