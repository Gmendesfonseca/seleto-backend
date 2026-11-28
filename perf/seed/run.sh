#!/usr/bin/env bash
# Usage: PGHOST=127.0.0.1 PGPORT=55433 PGUSER=postgres PGDATABASE=seleto perf/seed/run.sh
# Migrations must already be applied. Needs psql on PATH, or set PSQL="docker exec -i <container> psql -U postgres -d seleto".
set -euo pipefail
cd "$(dirname "$0")"
PSQL="${PSQL:-psql}"
$PSQL -X -q <seed.sql
