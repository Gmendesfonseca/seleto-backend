#!/usr/bin/env bash
# Kills the notifications container mid-flight against a running demo and asserts one email per outbox id.
set -uo pipefail

API="${API_URL:-http://localhost:15000/api/v1}"
MAILPIT="${MAILPIT_URL:-http://localhost:15025}"
COMPOSE=(docker compose -f "${COMPOSE_FILE:-compose.demo.yaml}")
EMAIL="${DEMO_LOGIN_EMAIL:-talent@acme.example.com}"
PASSWORD="${DEMO_PASSWORD:-demo-only-not-a-secret}"
CHANGES="${CHAOS_CHANGES:-12}"
WAIT_SECONDS="${WAIT_SECONDS:-90}"
STATUSES=(pending reviewing interview approved rejected withdrawn)

((CHANGES >= 10)) || { echo "CHAOS_CHANGES must be at least 10"; exit 2; }

outbox_ids() {
  "${COMPOSE[@]}" exec -T postgres psql -U seleto -d seleto -At -c \
    "select id from outbox_events where event_type = 'application.step_changed' order by id"
}

mailpit_outbox_ids() {
  local ids id
  ids=$(curl -fsS --max-time 5 "$MAILPIT/api/v1/messages?limit=500" | jq -r '.messages[].ID') || return 1
  for id in $ids; do
    curl -fsS --max-time 5 "$MAILPIT/api/v1/message/$id/headers" |
      jq -r '."X-Seleto-Outbox-Id"[0] // empty'
  done
}

assert_exactly_once() {
  local expected=$1 emails=$2 id count bad=0
  while read -r id; do
    [[ -n $id ]] || continue
    count=$(grep -c -x -- "$id" <<<"$emails")
    if ((count != 1)); then
      echo "outbox $id has $count emails"
      bad=1
    fi
  done <<<"$expected"
  return $bad
}

TOKEN=$(curl -fsS -X POST "$API/auth/signin" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.accessToken') || exit 1
auth=(-H "Authorization: Bearer $TOKEN")
VACANCY=$(curl -fsS "${auth[@]}" "$API/vacancies" | jq -r '.data[0].id')
APPS=$(curl -fsS "${auth[@]}" "$API/vacancies/$VACANCY/applications" | jq -r '.data[] | "\(.id) \(.status)"')
mapfile -t apps <<<"$APPS"
((${#apps[@]} > 0)) || { echo "no applications to change"; exit 1; }

before=$(outbox_ids) || exit 1
declare -A current
for line in "${apps[@]}"; do current[${line% *}]=${line#* }; done
ids=("${!current[@]}")

killed=0
for ((i = 0; i < CHANGES; i++)); do
  app=${ids[i % ${#ids[@]}]}
  status=
  for s in "${STATUSES[@]}"; do [[ $s != "${current[$app]}" ]] && { status=$s; break; }; done
  curl -fsS -X PUT "${auth[@]}" -H 'Content-Type: application/json' -d "{\"status\":\"$status\"}" \
    "$API/applications/$app" >/dev/null || { echo "status change $i failed"; exit 1; }
  current[$app]=$status
  if ((i == CHANGES / 2)); then
    echo "killing notifications after change $((i + 1)) of $CHANGES"
    docker kill "$("${COMPOSE[@]}" ps -q notifications)" >/dev/null || exit 1
    killed=1
  fi
done
((killed == 1)) || { echo "notifications was never killed"; exit 1; }
"${COMPOSE[@]}" start notifications >/dev/null || exit 1
echo "notifications started again"

after=$(outbox_ids) || exit 1
expected=$(comm -13 <(sort <<<"$before") <(sort <<<"$after"))
expected_count=$(grep -c . <<<"$expected")
((expected_count == CHANGES)) || { echo "FAIL  $CHANGES changes wrote $expected_count outbox rows"; exit 1; }

verify() {
  local want=$1 expected_ids=$2 deadline=$((SECONDS + ${3:-0})) emails count
  while true; do
    emails=$(mailpit_outbox_ids) || emails=
    count=0
    while read -r id; do [[ -n $id ]] && grep -q -x -- "$id" <<<"$emails" && ((count++)); done <<<"$expected_ids"
    ((count >= want || SECONDS >= deadline)) && break
    sleep 2
  done
  echo "$count of $want expected outbox ids have an email"
  ((count == want)) || return 1
  assert_exactly_once "$expected_ids" "$emails"
}

if verify "$CHANGES" "$expected" "$WAIT_SECONDS"; then
  echo "ok    $CHANGES status changes, notifications killed mid-flight, one email per outbox id"
else
  echo "FAIL  not every outbox id got exactly one email"
  exit 1
fi

echo "canary 1: expecting $((CHANGES + 1)) emails must fail"
if verify "$((CHANGES + 1))" "$expected" 0; then echo "CANARY BROKEN: N+1 passed"; exit 3; fi

echo "canary 2: an injected duplicate email must fail"
victim=$(head -n 1 <<<"$expected")
injected=$(curl -fsS -X POST "$MAILPIT/api/v1/send" -H 'Content-Type: application/json' -d "{
  \"From\":{\"Email\":\"canary@seleto.example.com\"},\"To\":[{\"Email\":\"canary@candidates.example.com\"}],
  \"Subject\":\"canary duplicate\",\"Text\":\"canary\",\"Headers\":{\"X-Seleto-Outbox-Id\":\"$victim\"}}" |
  jq -r '.ID') || exit 1
sleep 1
duplicate_failed=0
verify "$CHANGES" "$expected" 0 || duplicate_failed=1
curl -fsS -X DELETE "$MAILPIT/api/v1/messages" -H 'Content-Type: application/json' \
  -d "{\"IDs\":[\"$injected\"]}" >/dev/null
((duplicate_failed == 1)) || { echo "CANARY BROKEN: duplicate passed"; exit 3; }

verify "$CHANGES" "$expected" 0 || { echo "FAIL  after removing the canary email"; exit 1; }
echo "ok    canaries failed as expected, real check passes again"
