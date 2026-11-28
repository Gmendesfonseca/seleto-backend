# Matching ranking performance harness

Target: `GET /api/v1/vacancies/:id/best-candidates` (reads `candidate_vacancy_matches`, ordered by `match_score DESC`, default `LIMIT 50`; the pagination middleware rejects `limit > 30` only when it is passed explicitly).

Baseline numbers and diagnosis: [`results/baseline.md`](results/baseline.md).

## 1. Database and migrations

Any empty Postgres 16 database works. Example with Docker (adjust names and ports):

```bash
docker run -d --name seleto-perf-pg -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=seleto -p 127.0.0.1:55433:5432 postgres:16
docker run -d --name seleto-perf-redis -p 127.0.0.1:56379:6379 redis:7

npm run build
NODE_ENV=production DATABASE_URL=postgres://postgres:x@127.0.0.1:55433/seleto npm run migrate
```

## 2. Seed (about 3 minutes, about 1.2 GB)

Deterministic (`setseed`, md5-derived UUIDs) and re-runnable: it truncates the involved tables with `CASCADE`, which also empties roles, refresh tokens and other tables that reference `users`. Do not run it on a database you care about.

```bash
PGHOST=127.0.0.1 PGPORT=55433 PGUSER=postgres PGDATABASE=seleto perf/seed/run.sh
# or without a local psql client:
PSQL="docker exec -i seleto-perf-pg psql -U postgres -d seleto" perf/seed/run.sh
```

Volume: 200k persons (5 competences each, 0 to 3 experiences, formations for 80%), 50 global competences, 20 companies, 2,000 vacancies (3 to 6 requirements each), 1,000,542 applications and one `candidate_vacancy_matches` row per application. Volume knobs are the `\set` lines at the top of `seed/seed.sql`.

Hot vacancies (10,000 applications each), stable across runs because ids are `md5('vacancy:<n>')::uuid`:

| title     | id                                   |
| --------- | ------------------------------------ |
| Vacancy 1 | 3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a |
| Vacancy 2 | 27ea65e3-b079-9c66-d156-e5f75220394a |
| Vacancy 3 | c8b8911a-ff21-27e9-c8cd-b0ac12454e4d |

`Vacancy 100` (`2db19baf-3673-64bb-9b29-81a5a3aa987e`) has 486 applications and is the "small" reference.

Login: the seed creates a company user whose password is hashed with `pgcrypto` bcrypt (compatible with the app's `bcrypt.compare`), so no signup call is needed: `perf-company@seleto.test` / `Perf#12345`. Person users share the same password.

## 3. Start the app

Dev-only values, kept out of the repo. Put them in a script outside the tree:

```bash
export NODE_ENV=production PORT=5056 LOG_LEVEL=error,warn
export DB_HOST=127.0.0.1 DB_PORT=55433 DB_DATABASE=seleto DB_USERNAME=postgres DB_PASSWORD=x
export REDIS_HOST=127.0.0.1 REDIS_PORT=56379 JWT_SECRET=perf-dev-secret CORS_ORIGINS='*'
export DRIVE_DISK=local SMTP_HOST=localhost SMTP_PORT=2525 SMTP_USERNAME=x SMTP_PASSWORD=x SMTP_SECURE=false
export FROM_EMAIL=noreply@seleto.test FROM_HOST=http://localhost FRONTEND_URL=http://localhost:3500
export MONGODB_URI=mongodb://127.0.0.1:27017/tg AWS_ACCESS_KEY=x AWS_SECRET_KEY=x AWS_BUCKET=x AWS_REGION=sa-east-1
node dist/main
```

The app has a global `ThrottlerGuard` (60 requests per minute per IP). A load test run against it only measures 429s. For measurement, preload the bypass: `NODE_OPTIONS="-r $PWD/perf/no-throttle.js" node dist/main`. It patches the guard at runtime and changes no source.

To log every SQL statement from Sequelize add `DB_LOGGING=true`.

## 4. k6

Pinned image `grafana/k6:0.54.0`, host network. `setup()` signs in once and probes the endpoint (it aborts unless the ranking is non-empty); each iteration checks for status 200 and a non-empty array. Scenarios: a 15 s warm-up and a 60 s measured stage at a constant arrival rate. Thresholds are informational.

```bash
docker run --rm --network host -v "$PWD/perf/k6:/k6:ro" \
  -e VACANCY_ID=3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a -e RATE=200 \
  grafana/k6:0.54.0 run --quiet /k6/ranking.js
```

Env: `VACANCY_ID` (required), `RATE` (req/s, default 20), `DURATION` (default 60s), `WARMUP` (default 15s), `LIMIT` (optional query param, max 30), `BASE_URL`, `EMAIL`, `PASSWORD`. Read the `{ phase:measured }` lines of the summary, not the overall ones (they include the warm-up).

## 5. SQL and EXPLAIN

Statements as the app sends them: start with `DB_LOGGING=true` and read stdout. Statements as Postgres executes them, with durations:

```bash
psql ... -c "ALTER SYSTEM SET log_min_duration_statement=0" -c "select pg_reload_conf()"
# run the requests, then: docker logs --since <epoch> seleto-perf-pg
psql ... -c "ALTER SYSTEM RESET log_min_duration_statement" -c "select pg_reload_conf()"
```

`results/explain.sql` holds the `EXPLAIN (ANALYZE, BUFFERS)` statements (hot, small, and hot with index scans disabled); run `psql -f perf/results/explain.sql`. Its output at baseline is in `results/explain.txt`.
