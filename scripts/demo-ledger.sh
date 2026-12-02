#!/usr/bin/env bash
# Runs the money path end to end against a running demo (compose.demo.yaml) with real Seleto tokens:
# gig -> bid -> accept -> fund -> release in the marketplace, then checks the double-entry ledger that
# consumes the marketplace's outbox events through SQS. Asserts that every entry balances, that a
# redelivered event changes nothing, that killing the ledger mid-flight and restarting it converges
# on exactly the same balances, and that a second release is refused.
# Exits non-zero on any failed assertion. EXPECTED_PAYABLE_CENTS overrides the expected payable
# amount, which proves the assertions can fail.
set -uo pipefail

API="${API_URL:-http://localhost:15000/api/v1}"
MARKETPLACE="${MARKETPLACE_URL:-http://localhost:15300}"
LEDGER="${LEDGER_URL:-http://localhost:15401}"
COMPANY_EMAIL="${DEMO_COMPANY_EMAIL:-talent@acme.example.com}"
CANDIDATE_EMAIL="${DEMO_CANDIDATE_EMAIL:-ana@candidates.example.com}"
PASSWORD="${DEMO_PASSWORD:-demo-only-not-a-secret}"
AMOUNT_CENTS="${GIG_AMOUNT_CENTS:-900}"
EXPECTED_PAYABLE="${EXPECTED_PAYABLE_CENTS:-$AMOUNT_CENTS}"
WAIT_SECONDS="${WAIT_SECONDS:-60}"
COMPOSE=(docker compose -f "${COMPOSE_FILE:-compose.demo.yaml}")
QUEUE=http://floci:4566/000000000000/seleto-ledger-events
DLQ=http://floci:4566/000000000000/seleto-ledger-events-dlq
# Gigs in the kill-and-restart phase; their amounts are 1000, 1100, 1200 cents.
CHAOS_GIGS=3

failures=0
checks=0

check() { # description expected actual
  checks=$((checks + 1))
  if [[ $2 == "$3" ]]; then
    echo "ok    $1"
  else
    echo "FAIL  $1 (expected $2, got $3)"
    failures=$((failures + 1))
  fi
}

die() { echo "FAIL  $1"; exit 1; }

# json METHOD URL TOKEN [BODY] -> sets STATUS and BODY
json() {
  local args=(-s -o /dev/stdout -w '\n%{http_code}' --max-time 15 -X "$1" "$2" -H 'Content-Type: application/json')
  [[ -n ${3:-} ]] && args+=(-H "Authorization: Bearer $3")
  [[ -n ${4:-} ]] && args+=(--data "$4")
  local out
  out=$(curl "${args[@]}") || { STATUS=000; BODY=; return; }
  STATUS=${out##*$'\n'}
  BODY=${out%$'\n'*}
}

signin() { # email -> prints the signin response body
  curl -fsS --max-time 15 -X POST "$API/auth/signin" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg email "$1" --arg password "$PASSWORD" '{email: $email, password: $password}')"
}

claim() { # token claim
  cut -d. -f2 <<<"$1" | tr '_-' '/+' | base64 -d 2>/dev/null | jq -r ".$2 // \"null\""
}

# wait_until SECONDS DELAY command... : polls until the command succeeds or the deadline passes
wait_until() {
  local deadline=$((SECONDS + $1)) delay=$2
  shift 2
  until "$@"; do
    ((SECONDS < deadline)) || return 1
    sleep "$delay"
  done
}

wait_or_fail() { # description command... : bounded wait with a clear timeout message
  local what=$1
  shift
  wait_until "$WAIT_SECONDS" 1 "$@" || { echo "FAIL  timed out after ${WAIT_SECONDS}s waiting for $what"; failures=$((failures + 1)); return 1; }
}

ledger_path() { jq -rn --arg a "$1" '$a|@uri'; }
balance() { # account -> cents, 0 for an account the ledger has not seen
  local out status
  out=$(curl -s -w '\n%{http_code}' --max-time 5 "$LEDGER/balances/$(ledger_path "$1")") || { echo unreachable; return; }
  status=${out##*$'\n'}
  if [[ $status == 404 ]]; then echo 0; else jq -r .balanceCents <<<"${out%$'\n'*}"; fi
}
entries() { curl -fsS --max-time 5 "$LEDGER/entries?account=$(ledger_path "$1")&limit=500"; }
invariants() { curl -fsS --max-time 5 "$LEDGER/invariants"; }
entry_count() { invariants | jq -r .entryCount; }
ledger_sql() { "${COMPOSE[@]}" exec -T ledger-db psql -U ledger -d seleto_ledger -tAc "$1" | tr -d '[:space:]'; }

aws_sqs() { "${COMPOSE[@]}" --profile tools run --rm --no-deps -T aws sqs "$@"; }
queue_backlog() { # queue url -> messages waiting or in flight
  aws_sqs get-queue-attributes --queue-url "$1" --attribute-names All |
    jq -r '.Attributes | (.ApproximateNumberOfMessages | tonumber) + (.ApproximateNumberOfMessagesNotVisible | tonumber)'
}

# new_gig AMOUNT -> posts, bids, accepts and funds a gig; sets GIG_ID. Waits for the marketplace to fund it.
new_gig() {
  json POST "$MARKETPLACE/gigs" "$COMPANY" '{"title":"Ledger demo","description":"Money path","budget_cents":'"$1"'}'
  [[ $STATUS == 201 ]] || die "the company could not post a gig ($STATUS)"
  GIG_ID=$(jq -r .id <<<"$BODY")
  json POST "$MARKETPLACE/gigs/$GIG_ID/bids" "$CANDIDATE" '{"amount_cents":'"$1"',"message":"I can do it"}'
  [[ $STATUS == 201 ]] || die "the candidate could not bid ($STATUS)"
  local bid
  bid=$(jq -r .id <<<"$BODY")
  json POST "$MARKETPLACE/gigs/$GIG_ID/bids/$bid/accept" "$COMPANY"
  [[ $STATUS == 200 ]] || die "the company could not accept the bid ($STATUS)"
  json POST "$MARKETPLACE/gigs/$GIG_ID/escrow/fund" "$COMPANY"
  [[ $STATUS == 201 ]] || die "the company could not fund the escrow ($STATUS)"
}

escrow_status() { json GET "$MARKETPLACE/gigs/$1/escrow" "$COMPANY"; jq -r .status <<<"$BODY"; }
marketplace_funded() { [[ $(escrow_status "$1") == funded ]]; }
ledger_has() { [[ $(balance "$1") == "$2" ]]; }

# Every entry that touches the account must have debits equal to credits.
unbalanced_entries() { # account... -> number of entries whose lines do not sum to zero
  local account n total=0
  for account in "$@"; do
    n=$(entries "$account" | jq '[.entries[] | ([.lines[] | if .direction == "debit" then -.amountCents else .amountCents end] | add) | select(. != 0)] | length') || { echo unreachable; return; }
    total=$((total + n))
  done
  echo "$total"
}

echo "== signing in through the Seleto API"
company_session=$(signin "$COMPANY_EMAIL") || die "company sign-in failed"
candidate_session=$(signin "$CANDIDATE_EMAIL") || die "candidate sign-in failed"
COMPANY=$(jq -r .accessToken <<<"$company_session")
CANDIDATE=$(jq -r .accessToken <<<"$candidate_session")
[[ -n $COMPANY && $COMPANY != null && -n $CANDIDATE && $CANDIDATE != null ]] || die "no access token in the sign-in response"
PROFILE=$(claim "$CANDIDATE" profileId)
[[ $PROFILE != null ]] || die "the candidate token has no profileId"
PAYABLE="candidate_payable:$PROFILE"

echo "== services are up"
json GET "$MARKETPLACE/health"
check "the marketplace is healthy" 200 "$STATUS"
check "the ledger is healthy" ok "$(curl -fsS --max-time 5 "$LEDGER/health" | jq -r .status)"

echo "== fund and release one gig"
payable_before=$(balance "$PAYABLE")
new_gig "$AMOUNT_CENTS"
GIG=$GIG_ID
wait_or_fail "the marketplace to fund gig $GIG" marketplace_funded "$GIG"
check "the escrow becomes funded" funded "$(escrow_status "$GIG")"
wait_or_fail "the ledger to hold escrow:$GIG = $AMOUNT_CENTS" ledger_has "escrow:$GIG" "$AMOUNT_CENTS"
check "the ledger holds the funded amount in escrow:$GIG" "$AMOUNT_CENTS" "$(balance "escrow:$GIG")"

json POST "$MARKETPLACE/gigs/$GIG/escrow/release" "$COMPANY"
check "the company releases the escrow" 200 "$STATUS"
check "the escrow is released" released "$(jq -r .status <<<"$BODY")"
wait_or_fail "the ledger to hold escrow:$GIG = 0" ledger_has "escrow:$GIG" 0
payable_expected=$((payable_before + EXPECTED_PAYABLE))
wait_or_fail "the ledger to hold $PAYABLE = $payable_expected" ledger_has "$PAYABLE" "$payable_expected"
check "escrow:$GIG is empty in the ledger" 0 "$(balance "escrow:$GIG")"
check "$PAYABLE grew by the accepted bid ($EXPECTED_PAYABLE)" "$payable_expected" "$(balance "$PAYABLE")"

echo "== the books balance"
check "every entry touching the gig debits what it credits" 0 "$(unbalanced_entries "escrow:$GIG" "$PAYABLE")"
check "the whole ledger sums to zero" "true 0" "$(invariants | jq -r '"\(.balanced) \(.lineSum)"')"
gig_entries=$(entries "escrow:$GIG")
check "the gig has one funded and one released entry" "escrow.funded escrow.released" \
  "$(jq -r '[.entries[].type] | sort | join(" ")' <<<"$gig_entries")"

echo "== a redelivered event changes nothing"
funded_event=$(jq -r '[.entries[] | select(.type == "escrow.funded")][0].eventId' <<<"$gig_entries")
[[ -n $funded_event && $funded_event != null ]] || die "no funded event id in the ledger"
count_before=$(entry_count)
payable_now=$(balance "$PAYABLE")
duplicate=$(jq -nc --arg id "$funded_event" --arg gig "$GIG" --arg profile "$PROFILE" --argjson cents "$AMOUNT_CENTS" \
  '{eventId: $id, type: "escrow.funded", occurredAt: "2026-12-02T10:00:00Z",
    data: {gigId: $gig, escrowId: $gig, companyId: "company-demo", profileId: $profile, amountCents: $cents, currency: "BRL"}}')
for _ in 1 2; do
  aws_sqs send-message --queue-url "$QUEUE" --message-body "$duplicate" >/dev/null || die "could not send the duplicate event"
done
drained() { [[ $(queue_backlog "$QUEUE") == 0 ]]; }
wait_or_fail "the ledger queue to drain after the duplicates" drained
sleep 3
check "the duplicate added no entry" "$count_before" "$(entry_count)"
check "the duplicate left escrow:$GIG at 0" 0 "$(balance "escrow:$GIG")"
check "the duplicate left $PAYABLE unchanged" "$payable_now" "$(balance "$PAYABLE")"

echo "== a second release is refused"
json POST "$MARKETPLACE/gigs/$GIG/escrow/release" "$COMPANY"
check "the second release answers 409" 409 "$STATUS"
check "the second release says already_released" already_released "$(jq -r .error <<<"$BODY")"

echo "== kill the ledger while events are in flight"
chaos_ids=()
chaos_total=0
payable_base=$(balance "$PAYABLE")
count_base=$(entry_count)
for i in $(seq 1 "$CHAOS_GIGS"); do
  amount=$((900 + i * 100))
  new_gig "$amount"
  chaos_ids+=("$GIG_ID")
  chaos_total=$((chaos_total + amount))
done
for id in "${chaos_ids[@]}"; do wait_or_fail "the marketplace to fund gig $id" marketplace_funded "$id"; done
all_funded_in_ledger() { local id; for id in "${chaos_ids[@]}"; do [[ $(balance "escrow:$id") != 0 ]] || return 1; done; }
wait_or_fail "the ledger to post the $CHAOS_GIGS funded events" all_funded_in_ledger
for id in "${chaos_ids[@]}"; do
  json POST "$MARKETPLACE/gigs/$id/escrow/release" "$COMPANY"
  [[ $STATUS == 200 ]] || die "release of gig $id answered $STATUS"
done
total_entries=$((count_base + 2 * CHAOS_GIGS))
first_release_posted() { [[ $(ledger_sql 'SELECT count(*) FROM entries') -gt $((count_base + CHAOS_GIGS)) ]]; }
wait_until "$WAIT_SECONDS" 0.2 first_release_posted || die "the ledger never posted a release"
"${COMPOSE[@]}" kill -s SIGKILL ledger >/dev/null
partial=$(ledger_sql 'SELECT count(*) FROM entries')
echo "ledger killed with $partial of $total_entries entries posted"
check "the ledger was killed before it finished" yes "$([[ $partial -lt $total_entries ]] && echo yes || echo no)"
"${COMPOSE[@]}" up -d ledger >/dev/null 2>&1 || die "the ledger did not start again"
ledger_back() { [[ $(curl -s --max-time 3 "$LEDGER/health" | jq -r .status 2>/dev/null) == ok ]]; }
wait_or_fail "the restarted ledger to be healthy" ledger_back
converged() { [[ $(entry_count 2>/dev/null) == "$total_entries" ]]; }
wait_or_fail "the ledger to converge on $total_entries entries" converged
sleep 8 # redelivered messages for entries already posted must stay no-ops

echo "== balances converged exactly"
check "no entry was posted twice" "$total_entries" "$(entry_count)"
check "one entry per event id" "$(ledger_sql 'SELECT count(*) FROM entries')" "$(ledger_sql 'SELECT count(DISTINCT event_id) FROM entries')"
for id in "${chaos_ids[@]}"; do
  check "escrow:$id is empty" 0 "$(balance "escrow:$id")"
done
check "$PAYABLE received every released amount" $((payable_base + chaos_total)) "$(balance "$PAYABLE")"
check "every entry still debits what it credits" 0 "$(unbalanced_entries "$PAYABLE")"
check "the whole ledger still sums to zero" "true 0" "$(invariants | jq -r '"\(.balanced) \(.lineSum)"')"
check "nothing reached the dead-letter queue" 0 "$(queue_backlog "$DLQ")"

echo "== summary"
echo "gig $GIG released for $AMOUNT_CENTS cents, $PROFILE; kill phase gigs ${chaos_ids[*]}"
echo "$checks checks, $failures failed"
((failures == 0))
