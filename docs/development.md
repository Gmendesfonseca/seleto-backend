# Development setup

For reading and trying the project, use the reviewer demo in the [README](../README.md). This page is for changing the code.

## Run the API locally

```bash
docker compose up -d      # postgres:5432, redis:6379 and the api container on :5000
cp .env.example .env      # fill in local values
npm ci
npm run migrate
npm run start:dev
```

The dev `compose.yaml` has no MongoDB: nothing in `src/` or `test/` uses it.

`.env.example` enables the outbox relay, which needs `SQS_QUEUE_URL` and an SQS endpoint. Without an SQS emulator, set `OUTBOX_RELAY_ENABLED=false`; status changes still write their `outbox_events` row, but nothing is published and no email is sent. The full path (relay, SQS, the notifications service, Mailpit, Jaeger) runs in the [reviewer demo](../README.md#run-it).

## Tests

```bash
npm test                  # unit
npm run test:e2e          # end-to-end, every module plus the IDOR suite
npm run openapi:check     # regenerates openapi.json and src/metadata.ts, fails on a diff
```

The e2e specs, the IDOR suite in `test/security/` included, run real controllers and guards over stubbed repositories; the only run against a real database is the reviewer demo. Counts per run are in the job summary of the [CI workflow](https://github.com/Gmendesfonseca/seleto-backend/actions/workflows/ci.yml).

## Seed a ranked demo vacancy against a running API

With the API on port 5000, started with `RATE_LIMIT_AUTH_LIMIT=50` (the seed signs in six accounts, and auth routes allow 5 requests per minute per IP by default):

```bash
DEMO_PASSWORD=choose-a-password API_URL=http://127.0.0.1:5000/api/v1 npm run demo:seed
```

The script uses only public endpoints. It creates (or reuses) a demo company account, six global competences, and a "Senior Backend Engineer" vacancy with five weighted competence requirements. It then registers five candidate accounts with different skill levels, has each one apply, moves the first application to "interview" (which writes the outbox row) and prints the vacancy's ranking from `best-candidates`. Re-running it tolerates existing accounts and competences but creates a new vacancy each time.

## Tracing

Tracing is off unless `OTEL_TRACING_ENABLED=true` (with `OTEL_EXPORTER_OTLP_ENDPOINT`, for example a local Jaeger on `http://localhost:4318`). The relay can be turned off with `OUTBOX_RELAY_ENABLED=false`.
