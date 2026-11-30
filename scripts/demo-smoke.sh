#!/usr/bin/env bash
# Checks every URL of the reviewer tour against a running demo (compose.demo.yaml).
# Exits non-zero if any answers non-2xx, or if the seeded email or trace is missing.
set -uo pipefail

API="${API_URL:-http://localhost:15000}"
UI="${UI_URL:-http://localhost:15173}"
MAILPIT="${MAILPIT_URL:-http://localhost:15025}"
JAEGER="${JAEGER_URL:-http://localhost:15686}"
WAIT_SECONDS="${WAIT_SECONDS:-60}"

failures=0

# Retries until the deadline so the script also works right after `up -d` returns.
fetch() {
  local url=$1 deadline=$((SECONDS + WAIT_SECONDS)) body
  until body=$(curl -fsS --max-time 5 "$url" 2>/dev/null); do
    ((SECONDS >= deadline)) && return 1
    sleep 2
  done
  printf '%s' "$body"
}

check() {
  local label=$1 url=$2 pattern=${3:-}
  local body
  if ! body=$(fetch "$url"); then
    echo "FAIL  $label  $url (no 2xx response)"
    ((failures++))
  elif [[ -n $pattern ]] && ! grep -q -- "$pattern" <<<"$body"; then
    echo "FAIL  $label  $url (response lacks: $pattern)"
    ((failures++))
  else
    echo "ok    $label  $url"
  fi
}

check "Swagger UI" "$API/docs"
check "OpenAPI JSON" "$API/docs-json" '"openapi"'
check "Ranking UI" "$UI/"
check "Ranking UI config" "$UI/config.js" '"token":"ey'
check "Ranking remote manifest" "$UI/remote/mf-manifest.json" '"name": *"ranking"'
check "Mailpit UI" "$MAILPIT/"
check "Mailpit seeded email" "$MAILPIT/api/v1/messages" 'Your application for'
check "Jaeger UI" "$JAEGER/"
check "Jaeger cross-queue trace" "$JAEGER/api/traces?service=seleto-backend&operation=PUT&limit=20" 'smtp send'

if ((failures > 0)); then
  echo "$failures check(s) failed"
  exit 1
fi
echo "all checks passed"
