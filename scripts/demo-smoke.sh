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

# Retries until the deadline: the stack may still be starting, and the email and the trace
# arrive a few seconds after the seed (relay, queue, batched span export).
check() {
  local label=$1 url=$2 pattern=${3:-}
  local deadline=$((SECONDS + WAIT_SECONDS)) body reason
  while true; do
    if body=$(curl -fsS --max-time 5 "$url" 2>/dev/null); then
      if [[ -z $pattern ]] || grep -q -- "$pattern" <<<"$body"; then
        echo "ok    $label  $url"
        return
      fi
      reason="response lacks: $pattern"
    else
      reason="no 2xx response"
    fi
    if ((SECONDS >= deadline)); then
      echo "FAIL  $label  $url ($reason)"
      ((failures++))
      return
    fi
    sleep 2
  done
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
