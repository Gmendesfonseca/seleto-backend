#!/usr/bin/env bash
# Runs how an escrow can end against a running demo (compose.demo.yaml): released and paid out to the
# candidate, refunded after the candidate concedes a dispute, and released after the company concedes one.
# Asserts who may take each step, and that the double-entry ledger follows without a duplicate entry.
# Exits non-zero on any failed assertion. EXPECTED_PAYOUT_CENTS overrides the amount expected in the
# candidate's payable account, which proves the assertions can fail.
set -uo pipefail
. "$(dirname "$0")/demo-lib.sh"

EXPECTED_PAYOUT="${EXPECTED_PAYOUT_CENTS:-700}"

act() { json POST "$MARKETPLACE/gigs/$1/escrow/$2" "$3" "${4:-}"; }
is() { [[ $(escrow_status "$1") == "$2" ]]; }
paid() { json GET "$MARKETPLACE/gigs/$1/escrow" "$COMPANY"; [[ $(jq -r .payout_status <<<"$BODY") == paid ]]; }
fund() { new_gig "$1"; wait_or_fail "funding" marketplace_funded "$GIG_ID"; wait_or_fail "escrow in ledger" ledger_has "escrow:$GIG_ID" "$1"; }

sign_in_both

echo "== release and payout"
base=$(balance "$PAYABLE"); fund 700; G=$GIG_ID
act "$G" payout "$CANDIDATE"; check "payout before release is refused" 409 "$STATUS"
act "$G" release "$COMPANY"; check "company releases" 200 "$STATUS"
wait_or_fail "payable to grow" ledger_has "$PAYABLE" $((base + 700)); check "payable grew by 700" $((base + EXPECTED_PAYOUT)) "$(balance "$PAYABLE")"
act "$G" payout "$COMPANY"; check "company cannot ask for the payout" 403 "$STATUS"
act "$G" payout "$CANDIDATE"; check "candidate asks for the payout" 201 "$STATUS"
wait_or_fail "payout paid" paid "$G"; check "payout is paid" yes "$(paid "$G" && echo yes || echo no)"
wait_or_fail "payable to drop" ledger_has "$PAYABLE" "$base"; check "payable is back to its start" "$base" "$(balance "$PAYABLE")"

echo "== dispute conceded by the candidate: refund"
fund 800; R=$GIG_ID
act "$R" dispute "$COMPANY" '{"reason":"not delivered"}'; check "company disputes" 200 "$STATUS"
act "$R" refund "$COMPANY"; check "company cannot refund itself" 403 "$STATUS"
act "$R" refund "$CANDIDATE"; check "candidate concedes with a refund" 201 "$STATUS"
wait_or_fail "refunded" is "$R" refunded; check "escrow is refunded" refunded "$(escrow_status "$R")"
wait_or_fail "escrow emptied" ledger_has "escrow:$R" 0; check "escrow is empty in the ledger" 0 "$(balance "escrow:$R")"
act "$R" release "$COMPANY"; check "release after refund is refused" 409 "$STATUS"
check "payable did not move" "$base" "$(balance "$PAYABLE")"

echo "== dispute conceded by the company: release"
fund 600; D=$GIG_ID
act "$D" dispute "$CANDIDATE" '{"reason":"work accepted"}'; check "candidate disputes" 200 "$STATUS"
act "$D" release "$COMPANY"; check "company concedes" 200 "$STATUS"
wait_or_fail "payable to grow" ledger_has "$PAYABLE" $((base + 600)); check "payable grew by 600" $((base + 600)) "$(balance "$PAYABLE")"

sleep 6 # duplicate webhooks and redelivered messages must change nothing
check "refund posted once" "escrow.funded escrow.refunded" "$(entries "escrow:$R" | jq -r '[.entries[].type]|sort|join(" ")')"
check "every entry balances" 0 "$(unbalanced_entries "escrow:$G" "escrow:$R" "escrow:$D" "$PAYABLE")"
check "the whole ledger sums to zero" "true 0" "$(invariants | jq -r '"\(.balanced) \(.lineSum)"')"
check "nothing reached the dead-letter queue" 0 "$(queue_backlog "$DLQ")"

echo "$checks checks, $failures failed"
((failures == 0))
