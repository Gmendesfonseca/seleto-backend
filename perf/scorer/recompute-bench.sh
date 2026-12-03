#!/usr/bin/env bash
# End to end: PUT /vacancies/:id/competence-requirements on the hot vacancy of the seeded perf database
# (perf/README.md), MATCHING_ENGINE=ts vs rust, interleaved, app restarted before each run.
# The PUT body is the vacancy's current requirements, so the data stays unchanged.
#
#   npm run build && npm run build:native
#   OUT=/some/dir perf/scorer/recompute-bench.sh        # needs the seeded database, see perf/README.md
#
# Settings: OUT (required, raw output dir), RUNS (default 3), PORT (5056), DB_PORT (55433),
# REDIS_PORT (56379), PG_CONTAINER (name of the Postgres container, used to count statements).
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${OUT:?set OUT to a directory for the raw output}"
RUNS="${RUNS:-3}"
PORT="${PORT:-5056}"
DB_PORT="${DB_PORT:-55433}"
REDIS_PORT="${REDIS_PORT:-56379}"
PG_CONTAINER="${PG_CONTAINER:-seleto-perf-pg}"
VACANCY_ID="${VACANCY_ID:-3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a}"
OWNER_EMAIL="${OWNER_EMAIL:-company2@seleto.test}"
OWNER_PASSWORD="${OWNER_PASSWORD:-Perf#12345}"
BASE="http://127.0.0.1:$PORT"
mkdir -p "$OUT"
PSQL=(docker exec -i "$PG_CONTAINER" psql -U postgres -d seleto -qAt)

start_app() { # engine, logfile
  NODE_ENV=production PORT="$PORT" LOG_LEVEL=error,warn MATCHING_ENGINE="$1" \
    DB_HOST=127.0.0.1 DB_PORT="$DB_PORT" DB_DATABASE=seleto DB_USERNAME=postgres DB_PASSWORD=x \
    REDIS_HOST=127.0.0.1 REDIS_PORT="$REDIS_PORT" JWT_SECRET=perf-dev-secret CORS_ORIGINS='*' \
    DRIVE_DISK=local SMTP_HOST=localhost SMTP_PORT=2525 SMTP_USERNAME=x SMTP_PASSWORD=x SMTP_SECURE=false \
    FROM_EMAIL=noreply@seleto.test FROM_HOST=http://localhost FRONTEND_URL=http://localhost:3500 \
    OUTBOX_RELAY_ENABLED=false AWS_ACCESS_KEY=x AWS_SECRET_KEY=x AWS_BUCKET=x AWS_REGION=sa-east-1 \
    node -r ./perf/no-throttle.js -r ./perf/scorer/time-engine.js dist/main > "$2" 2>&1 &
  APP_PID=$!
  for _ in $(seq 1 60); do
    curl -s -o /dev/null "$BASE/api/v1/auth/signin" && return 0
    kill -0 "$APP_PID" 2>/dev/null || { echo "app exited early, see $2" >&2; return 1; }
    sleep 1
  done
  echo "app did not come up, see $2" >&2
  return 1
}

for run in $(seq 1 "$RUNS"); do
  for engine in ts rust; do
    label="$engine-run$run"
    start_app "$engine" "$OUT/app-$label.log"

    token=$(curl -s -X POST "$BASE/api/v1/auth/signin" -H 'Content-Type: application/json' \
      -d "{\"email\":\"$OWNER_EMAIL\",\"password\":\"$OWNER_PASSWORD\"}" | jq -r '.accessToken // .access_token')
    [ -n "$token" ] && [ "$token" != null ] || { echo "signin failed" >&2; kill "$APP_PID"; exit 1; }
    body=$(curl -s "$BASE/api/v1/vacancies/$VACANCY_ID/competence-requirements" -H "Authorization: Bearer $token" \
      | jq -c '{requirements: [.[] | {competenceId, priority, minimumYearsExperience, weight}]}')

    "${PSQL[@]}" -c "ALTER SYSTEM SET log_min_duration_statement=0" -c "select pg_reload_conf()" > /dev/null
    sleep 1
    epoch=$(date +%s)
    http=$(curl -s -o "$OUT/put-$label.body" -w '%{http_code} %{time_total}' -X PUT \
      "$BASE/api/v1/vacancies/$VACANCY_ID/competence-requirements" \
      -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$body")
    "${PSQL[@]}" -c "ALTER SYSTEM RESET log_min_duration_statement" -c "select pg_reload_conf()" > /dev/null
    statements=$(docker logs --since "$epoch" "$PG_CONTAINER" 2>&1 | grep -cE 'LOG:  duration: .* (statement|execute)' || true)
    engine_ms=$(grep "^engine-time" "$OUT/app-$label.log" | awk '{s+=$3; n+=$4} END {printf "%.3f over %d candidates", s, n}')
    rss_kb=$(awk '/VmHWM/ {print $2}' "/proc/$APP_PID/status")
    kill "$APP_PID"
    wait "$APP_PID" 2>/dev/null || true

    echo "$label http_and_seconds=$http statements=$statements engine_ms=[$engine_ms] peak_rss_kb=$rss_kb" >> "$OUT/runs.txt"
    tail -1 "$OUT/runs.txt"
  done
done
