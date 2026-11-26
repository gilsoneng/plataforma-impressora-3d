#!/usr/bin/env bash
# Sobe um Postgres descartável, aplica as migrations e roda as asserções de regras de acesso e gatilhos.
# Requer binários do PostgreSQL 15+ (initdb, pg_ctl, psql). Uso: bash tests/db/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${PG_BIN:-$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | tail -1)")}"
DIR="$(mktemp -d)"
PORT="${PG_PORT:-55432}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then id pgtest >/dev/null 2>&1 || useradd -M pgtest; chown pgtest "$DIR"; RUNAS="su pgtest -c"; fi
run() { if [ -n "$RUNAS" ]; then $RUNAS "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null" || true; rm -rf "$DIR"' EXIT
P="$BIN/psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$P -f "$ROOT/tests/db/supabase_stubs.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do $P -f "$f"; done
$P -f "$ROOT/tests/db/assertions.sql"
