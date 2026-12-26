#!/usr/bin/env bash
# Runs the money path end to end against a running demo (compose.demo.yaml) with real Seleto tokens:
# gig -> bid -> accept -> fund -> release in the marketplace, then checks the double-entry ledger that
# consumes the marketplace's outbox events through SQS. Asserts that every entry balances, that a
# redelivered event changes nothing, that killing the ledger mid-flight and restarting it converges
# on exactly the same balances, and that a second release is refused.
# Exits non-zero on any failed assertion. EXPECTED_PAYABLE_CENTS overrides the expected payable
# amount, which proves the assertions can fail.
set -uo pipefail
. "$(dirname "$0")/demo-lib.sh"

AMOUNT_CENTS="${GIG_AMOUNT_CENTS:-900}"
EXPECTED_PAYABLE="${EXPECTED_PAYABLE_CENTS:-$AMOUNT_CENTS}"
# Gigs in the kill-and-restart phase; their amounts are 1000, 1100, 1200 cents.
CHAOS_GIGS=3

sign_in_both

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
