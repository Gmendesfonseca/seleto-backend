#!/usr/bin/env bash
# Checks every URL of the reviewer tour against a running demo (compose.demo.yaml).
# Exits non-zero if any answers non-2xx, if the seeded email or trace is missing, or if the
# Nest and Elixir senders disagree on an email (NOTIFICATIONS_OWNER=both parity window).
set -uo pipefail

API="${API_URL:-http://localhost:15000}"
UI="${UI_URL:-http://localhost:15173}"
MAILPIT="${MAILPIT_URL:-http://localhost:15025}"
JAEGER="${JAEGER_URL:-http://localhost:15686}"
NOTIFICATIONS="${NOTIFICATIONS_URL:-http://localhost:15400}"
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
check "Notifications service health" "$NOTIFICATIONS/health" '"ok"'
check "Jaeger cross-queue trace" "$JAEGER/api/traces?service=seleto-backend&operation=PUT&limit=20" 'smtp send'

# Prints "<outboxId>" for the first outbox id emailed by both senders with identical
# Subject, To, text and HTML; prints nothing otherwise.
parity_outbox_id() {
  local ids id sender
  declare -A nest elixir
  ids=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/messages?limit=200" | jq -r '.messages[].ID') || return
  for id in $ids; do
    local headers
    headers=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/message/$id/headers") || continue
    local outbox
    outbox=$(jq -r '."X-Seleto-Outbox-Id"[0] // empty' <<<"$headers")
    sender=$(jq -r '."X-Seleto-Sender"[0] // empty' <<<"$headers")
    [[ -n $outbox ]] || continue
    case $sender in
      nest) nest[$outbox]=$id ;;
      elixir) elixir[$outbox]=$id ;;
    esac
  done
  local fields='{subject: .Subject, to: [.To[].Address], text: .Text, html: .HTML}'
  for outbox in "${!nest[@]}"; do
    [[ -n ${elixir[$outbox]:-} ]] || continue
    local a b
    a=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/message/${nest[$outbox]}" | jq -cS "$fields") || continue
    b=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/message/${elixir[$outbox]}" | jq -cS "$fields") || continue
    if [[ $a == "$b" ]]; then
      echo "$outbox"
      return
    fi
  done
}

deadline=$((SECONDS + WAIT_SECONDS))
while true; do
  outbox=$(parity_outbox_id)
  if [[ -n $outbox ]]; then
    echo "ok    Nest/Elixir email parity  outbox $outbox"
    break
  fi
  if ((SECONDS >= deadline)); then
    echo "FAIL  Nest/Elixir email parity  (no outbox id emailed identically by both senders)"
    ((failures++))
    break
  fi
  sleep 2
done

if ((failures > 0)); then
  echo "$failures check(s) failed"
  exit 1
fi
echo "all checks passed"
