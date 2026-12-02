#!/usr/bin/env bash
# Runs the gig marketplace flow against a running demo (compose.demo.yaml) with real Seleto tokens:
# the seeded company and candidate sign in through the Seleto API, the company posts a gig, the
# candidate bids, the company accepts and funds, and the fake PSP's duplicate webhooks must leave
# exactly one funded escrow. Also asserts the marketplace refuses the API's refresh token.
# Exits non-zero on any failed assertion.
set -uo pipefail

API="${API_URL:-http://localhost:15000/api/v1}"
MARKETPLACE="${MARKETPLACE_URL:-http://localhost:15300}"
PSP="${PSP_URL:-http://localhost:15301}"
COMPANY_EMAIL="${DEMO_COMPANY_EMAIL:-talent@acme.example.com}"
CANDIDATE_EMAIL="${DEMO_CANDIDATE_EMAIL:-ana@candidates.example.com}"
PASSWORD="${DEMO_PASSWORD:-demo-only-not-a-secret}"
EXPECTED_FUNDED="${EXPECTED_FUNDED_ESCROWS:-1}"
MIN_DELIVERIES="${MIN_PSP_DELIVERIES:-3}"
WAIT_SECONDS="${WAIT_SECONDS:-60}"
COMPOSE=(docker compose -f "${COMPOSE_FILE:-compose.demo.yaml}")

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

check_at_least() { # description minimum actual
  checks=$((checks + 1))
  if [[ $3 =~ ^[0-9]+$ ]] && (($3 >= $2)); then
    echo "ok    $1 ($3)"
  else
    echo "FAIL  $1 (expected >= $2, got $3)"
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

wait_until() { # seconds command...
  local deadline=$((SECONDS + $1))
  shift
  until "$@"; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
}

echo "== signing in through the Seleto API"
company_session=$(signin "$COMPANY_EMAIL") || die "company sign-in failed"
candidate_session=$(signin "$CANDIDATE_EMAIL") || die "candidate sign-in failed"
COMPANY=$(jq -r .accessToken <<<"$company_session")
CANDIDATE=$(jq -r .accessToken <<<"$candidate_session")
REFRESH=$(jq -r '.refreshToken // empty' <<<"$company_session")
[[ -n $COMPANY && $COMPANY != null && -n $CANDIDATE && $CANDIDATE != null ]] || die "no access token in the sign-in response"
[[ -n $REFRESH ]] || die "no refresh token in the sign-in response"
check "the company token carries a companyId" yes "$([[ $(claim "$COMPANY" companyId) != null ]] && echo yes || echo no)"
check "the candidate token has no companyId" null "$(claim "$CANDIDATE" companyId)"

echo "== marketplace flow"
json GET "$MARKETPLACE/health"
check "the marketplace is healthy" 200 "$STATUS"

json POST "$MARKETPLACE/gigs" "$COMPANY" '{"title":"Landing page","description":"Build it","budget_cents":1000}'
check "the company posts a gig" 201 "$STATUS"
GIG_ID=$(jq -r .id <<<"$BODY")

json POST "$MARKETPLACE/gigs/$GIG_ID/bids" "$CANDIDATE" '{"amount_cents":900,"message":"I can do it"}'
check "the candidate bids" 201 "$STATUS"
BID_ID=$(jq -r .id <<<"$BODY")

json POST "$MARKETPLACE/gigs/$GIG_ID/bids/$BID_ID/accept" "$COMPANY"
check "the company accepts the bid" 200 "$STATUS"

json POST "$MARKETPLACE/gigs/$GIG_ID/escrow/fund" "$COMPANY"
check "the company funds the escrow" 201 "$STATUS"
PAYMENT_ID=$(jq -r .psp_payment_id <<<"$BODY")

escrow_funded() {
  json GET "$MARKETPLACE/gigs/$GIG_ID/escrow" "$COMPANY"
  [[ $(jq -r .status <<<"$BODY") == funded ]]
}
wait_until "$WAIT_SECONDS" escrow_funded
check "the escrow becomes funded" funded "$(jq -r .status <<<"$BODY")"

deliveries() { curl -fsS --max-time 5 "$PSP/payments/$PAYMENT_ID" | jq -r .deliveries; }
duplicates_arrived() { [[ $(deliveries) =~ ^[0-9]+$ ]] && (($(deliveries) >= MIN_DELIVERIES)); }
wait_until "$WAIT_SECONDS" duplicates_arrived
check_at_least "the PSP delivered the webhook at least $MIN_DELIVERIES times" "$MIN_DELIVERIES" "$(deliveries)"

funded=$("${COMPOSE[@]}" exec -T marketplace-db psql -U postgres -d seleto_marketplace_production -tAc \
  "SELECT count(*) FROM escrows WHERE gig_id = $GIG_ID AND status = 'funded'" | tr -d '[:space:]')
check "exactly $EXPECTED_FUNDED funded escrow despite the duplicate deliveries" "$EXPECTED_FUNDED" "$funded"

echo "== guards"
json POST "$MARKETPLACE/gigs" "$REFRESH" '{"title":"x","description":"x","budget_cents":1}'
check "the marketplace refuses the API's refresh token" 401 "$STATUS"

echo "== summary"
echo "gig $GIG_ID, bid $BID_ID, payment $PAYMENT_ID, PSP deliveries $(deliveries)"
echo "$checks checks, $failures failed"
((failures == 0))
