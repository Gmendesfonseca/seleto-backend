#!/usr/bin/env bash
# Checks every URL of the reviewer tour against a running demo (compose.demo.yaml).
# Exits non-zero if any answers non-2xx, if the seeded email or trace is missing, if an outbox id
# was emailed more than once or by a sender other than Elixir, or if no Jaeger trace spans both
# services with the consumer span below the relay's publish span, or if the live status broadcast
# does not reach a socket joined to the company topic.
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

# Reads "<outboxId> <sender>" lines on stdin, one per email. Passes when there is at least one
# line and every outbox id appears exactly once, sent by elixir. Prints why it failed.
emails_ok() {
  local lines bad
  lines=$(cat)
  [[ -n $lines ]] || { echo "no emails carry an outbox id"; return 1; }
  bad=$(awk '{count[$1]++; if ($2 != "elixir") wrong[$1]=$2}
    END {for (id in count) {
      if (count[id] != 1) print id " was emailed " count[id] " times";
      if (id in wrong) print id " was sent by " wrong[id]}}' <<<"$lines")
  [[ -z $bad ]] || { echo "$bad"; return 1; }
}

# Reads Jaeger's /api/traces JSON on stdin. Passes when one trace holds a
# "sqs process candidate-notification" span of seleto-notifications that descends from an
# "outbox.relay publish" span of seleto-backend.
trace_ok() {
  jq -e '
    def up($by): (.references[]? | .spanID) as $pid | $by[$pid] | select(. != null) | (., up($by));
    [.data[]? | . as $t
      | ($t.spans | map({key: .spanID, value: .}) | from_entries) as $by
      | $t.processes as $p
      | any($t.spans[];
          .operationName == "sqs process candidate-notification"
          and $p[.processID].serviceName == "seleto-notifications"
          and any(up($by); .operationName == "outbox.relay publish"
                           and $p[.processID].serviceName == "seleto-backend"))
    ] | any' >/dev/null
}

mailpit_outbox_senders() {
  local ids id headers outbox sender
  ids=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/messages?limit=200" | jq -r '.messages[].ID') || return
  for id in $ids; do
    headers=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/message/$id/headers") || continue
    outbox=$(jq -r '."X-Seleto-Outbox-Id"[0] // empty' <<<"$headers")
    sender=$(jq -r '."X-Seleto-Sender"[0] // empty' <<<"$headers")
    if [[ -n $outbox ]]; then echo "$outbox ${sender:-none}"; fi
  done
}

email_check() { mailpit_outbox_senders | emails_ok; }

trace_check() {
  curl -fsS --max-time 5 "$JAEGER/api/traces?service=seleto-backend&operation=PUT&limit=20" | trace_ok ||
    { echo "no trace spans both services with the consumer below the publish span"; return 1; }
}

# Runs the function until it passes or the deadline, printing the last reason on failure.
retry() {
  local label=$1 fn=$2 deadline=$((SECONDS + WAIT_SECONDS)) out
  while true; do
    if out=$($fn 2>&1); then
      echo "ok    $label"
      return
    fi
    if ((SECONDS >= deadline)); then
      echo "FAIL  $label ($out)"
      ((failures++))
      return
    fi
    sleep 2
  done
}

# Live status: the canary run feeds the checks expectations that cannot hold and must see them fail
# before the real run counts.
live_check() {
  node "$(dirname "${BASH_SOURCE[0]}")/demo-live-check.mjs" --canary || return 1
  node "$(dirname "${BASH_SOURCE[0]}")/demo-live-check.mjs"
}

main() {
  check "Swagger UI" "$API/docs"
  check "OpenAPI JSON" "$API/docs-json" '"openapi"'
  check "Ranking UI" "$UI/"
  check "Ranking UI config" "$UI/config.js" '"token":"ey'
  check "Ranking remote manifest" "$UI/remote/mf-manifest.json" '"name": *"ranking"'
  check "Mailpit UI" "$MAILPIT/"
  check "Mailpit seeded email" "$MAILPIT/api/v1/messages" 'Your application for'
  check "Jaeger UI" "$JAEGER/"
  check "Notifications service health" "$NOTIFICATIONS/health" '"ok"'
  retry "One email per outbox id, sent by elixir" email_check
  retry "Jaeger trace: sqs process candidate-notification below outbox.relay publish" trace_check
  retry "Live status broadcast and forbidden foreign join" live_check

  if ((failures > 0)); then
    echo "$failures check(s) failed"
    exit 1
  fi
  echo "all checks passed"
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main
fi
