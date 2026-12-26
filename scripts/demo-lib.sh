#!/usr/bin/env bash
# Helpers shared by the money scripts of the demo. Sourced by them, not run on its own.
API="${API_URL:-http://localhost:15000/api/v1}"
MARKETPLACE="${MARKETPLACE_URL:-http://localhost:15300}"
LEDGER="${LEDGER_URL:-http://localhost:15401}"
COMPANY_EMAIL="${DEMO_COMPANY_EMAIL:-talent@acme.example.com}"
CANDIDATE_EMAIL="${DEMO_CANDIDATE_EMAIL:-ana@candidates.example.com}"
PASSWORD="${DEMO_PASSWORD:-demo-only-not-a-secret}"
WAIT_SECONDS="${WAIT_SECONDS:-60}"
COMPOSE=(docker compose -f "${COMPOSE_FILE:-compose.demo.yaml}")
QUEUE=http://floci:4566/000000000000/seleto-ledger-events
DLQ=http://floci:4566/000000000000/seleto-ledger-events-dlq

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

# Signs in as the seeded company and candidate; sets COMPANY, CANDIDATE, PROFILE and PAYABLE.
sign_in_both() {
  echo "== signing in through the Seleto API"
  local company_session candidate_session
  company_session=$(signin "$COMPANY_EMAIL") || die "company sign-in failed"
  candidate_session=$(signin "$CANDIDATE_EMAIL") || die "candidate sign-in failed"
  COMPANY=$(jq -r .accessToken <<<"$company_session")
  CANDIDATE=$(jq -r .accessToken <<<"$candidate_session")
  [[ -n $COMPANY && $COMPANY != null && -n $CANDIDATE && $CANDIDATE != null ]] || die "no access token in the sign-in response"
  PROFILE=$(claim "$CANDIDATE" profileId)
  [[ $PROFILE != null ]] || die "the candidate token has no profileId"
  PAYABLE="candidate_payable:$PROFILE"
}
