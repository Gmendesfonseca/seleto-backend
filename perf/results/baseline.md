# Baseline: GET /api/v1/vacancies/:id/best-candidates

Branch `perf/matching-ranking`, base commit `20aed41150d943cc77a06c8fc940dab792a27ad0`, measured 2026-11-28. Nothing in `src/` was changed. See `../README.md` to reproduce.

## Headline

The endpoint is already cheap on this dataset: it issues **one** SQL statement per request, an index-only-ordered top-50 read of the precomputed `candidate_vacancy_matches` table. It does not compute any score at request time. Postgres executes it in about 0.09 to 0.34 ms; the rest of the 3 ms request time is Node. In practice the limits found are the global rate limit (60 req/min per IP, returns 429) and a single-process Node CPU ceiling of about 950 req/s. The scoring work (JS loops over experiences, competences, formations) lives in `POST /matching/calculate/:personId/:vacancyId`, which runs on application creation, not in this endpoint.

## Machine and data

- CPU: 13th Gen Intel Core i7-13650HX, 20 logical cores (`nproc` = 20), 30 GB RAM. Postgres, Redis, Node and k6 all share this machine and it was not idle (other containers and sessions), so treat absolute numbers as indicative.
- PostgreSQL 16.15 (Docker, default config, `shared_buffers` default). Node app: single process, `node dist/main`, Sequelize default pool.
- Row counts after seed: users 200,020; companies 20; persons 200,000; competences 50; person_competences 1,000,000; person_experiences 300,000; person_formations 160,000; vacancies 2,000; vacancy_competence_requirements 9,000; applications 1,000,542; candidate_vacancy_matches 1,000,542.
- Sizes: candidate_vacancy_matches 554 MB total (with indexes), applications 189 MB, person_competences 247 MB.
- Seed duration 3 min 17 s. Sanity checks: hot vacancy `3ad5c7f3-...` has exactly 10,000 applications and 10,000 match rows; `match_score` has 10,001 distinct values from 0.00 to 100.00 and the response is sorted descending (99.99, 99.98, ...). (The first seed run had a bug that gave every match the same score; found by inspecting the response and fixed before any measurement below.)
- Response: 50 rows, about 30 KB JSON.

## Single requests (curl, localhost, after signin; seconds)

| request                      | cold (first after app start) | warm (3 runs)          |
| ---------------------------- | ---------------------------- | ---------------------- |
| hot vacancy (10k matches)    | 0.0064                       | 0.0040, 0.0037, 0.0041 |
| small vacancy (486 matches)  | 0.0036                       | 0.0032, 0.0033, 0.0038 |

"Cold" is the first request after process start but after the signin call, which already warmed the JWT path, the pool and the model code. A true first-hit also pays the connection setup.

## k6 (constant arrival rate, 15 s warm-up + 60 s measured, hot vacancy, 0 non-200 responses in every run)

Measured stage only (`{phase:measured}`):

| target rate | achieved req/s | avg      | p50      | p95      | p99      | max      | error rate | note |
| ----------- | -------------- | -------- | -------- | -------- | -------- | -------- | ---------- | ---- |
| 200 req/s   | 200            | 3.06 ms  | 2.83 ms  | 5.12 ms  | 7.29 ms  | 20.8 ms  | 0%         | 40 VUs max |
| 500 req/s   | 500            | 1.78 ms  | 1.70 ms  | 2.84 ms  | 3.55 ms  | 11.7 ms  | 0%         | rerun, see below |
| 1000 req/s  | about 959      | 168.8 ms | 196.8 ms | 227.5 ms | 279.9 ms | 573.6 ms | 0%         | saturated: 4,809 dropped iterations, 400 VUs |

Caveat: the first 500 req/s run was degraded (p95 630 ms, 427 req/s, 5,451 dropped iterations, max 2.6 s) while an identical rerun minutes later was clean (above). I did not find the cause; the machine was shared and noisy. UNVERIFIED whether it was host contention or a stall inside the app (GC, pool). Run-to-run variance is therefore real at 500 req/s; the 200 req/s figures were stable and the 1000 req/s run is a saturation figure, not a latency figure.

Per-process CPU during the clean 500 req/s run: Node about 50 to 70% of one core, Postgres container 12 to 14%. The 1000 req/s target saturates the single Node thread.

Rate limit, default build: 80 sequential curls gave 52 x 200 and 28 x 429 (the global `ThrottlerGuard` allows 60 per minute per IP including the signin call). The k6 runs above used `perf/no-throttle.js` to bypass it.

Auth only: a request without a token gets 401; the endpoint has no ownership check (any signed-in user can read any vacancy's ranking), noted but out of scope.

## SQL issued per request

Captured two ways: Sequelize logging (`DB_LOGGING=true`) for one request, and Postgres `log_min_duration_statement=0` over a 20 s run at 200 req/s (5,003 requests; setting reset to -1 afterwards and verified).

Statements per request: **1**. Postgres logged 5,002 statements on `candidate_vacancy_matches` for 5,003 HTTP requests (the 5,003 HTTP requests are the signin, the setup probe and 5,001 loop requests; the signin issues 2 statements on users and companies). No N+1.

```sql
SELECT "id", "person_id" AS "personId", "vacancy_id" AS "vacancyId", "match_score" AS "matchScore",
       "score_breakdown" AS "scoreBreakdown", "matched_competences_count" AS "matchedCompetencesCount",
       "required_competences_count" AS "requiredCompetencesCount", "total_competences_count" AS "totalCompetencesCount",
       "calculated_at" AS "calculatedAt", "created_at" AS "createdAt", "updated_at" AS "updatedAt", "person_id", "vacancy_id"
FROM "candidate_vacancy_matches" AS "CandidateVacancyMatch"
WHERE "CandidateVacancyMatch"."vacancy_id" = '<id>' AND "CandidateVacancyMatch"."match_score" >= 0
ORDER BY "matchScore" DESC LIMIT 50;
```

Server-side duration over the 5,002 executions: mean 0.34 ms, p50 0.342 ms, p95 0.47 ms, max 0.85 ms.

For comparison, `POST /matching/calculate/:person/:vacancy` (the scoring path, not benchmarked further) issues 4 statements (person with competences/experiences/formations joins, vacancy with requirements join, then two on `candidate_vacancy_matches` for the upsert), 0.1 to 19 ms each (first call cold), request time 44 ms first, 7 to 10 ms after.

## EXPLAIN (ANALYZE, BUFFERS)

Full output in `explain.txt`, statements in `explain.sql`.

- Hot vacancy: `Index Scan Backward using candidate_vacancy_matches_vacancy_id_match_score`, 53 buffer hits, execution 0.087 ms (planning 0.375 ms).
- Small vacancy: same plan, 32 hits + 20 reads (cold cache), execution 1.83 ms.
- Hot vacancy with index scans disabled (what a missing index would cost): Parallel Seq Scan over 1M rows, 36,775 buffers, execution 91.4 ms. Only a regression guard; the index exists.

Existing indexes on `candidate_vacancy_matches`: pkey(id), (person_id), (vacancy_id), unique (person_id, vacancy_id), (match_score), (calculated_at), (vacancy_id, match_score), (person_id, match_score). The composite (vacancy_id, match_score) serves this query. Indexes on applications: pkey, applicant_id, vacancy_id, status, created_at, deleted_at. On person_competences: pkey, person_id, competence_id, unique (person_id, competence_id), proficiency_level, source_experience_id, source_formation_id. On vacancy_competence_requirements: pkey, vacancy_id, competence_id, unique (vacancy_id, competence_id), priority, weight.

## Where the time goes

At 200 req/s the client-observed average is about 3.06 ms. Postgres execution is 0.34 ms on average, so roughly 11% of the request is SQL and about 2.7 ms (89%) is outside it: network and pool checkout (sub-millisecond on localhost), Sequelize hydrating 50 model instances with their JSONB, serializing about 30 KB of JSON (each row carries `personId`/`person_id` and `vacancyId`/`vacancy_id` twice), the guards, pagination middleware and Nest pipeline. At saturation (about 950 req/s) the Node process is the bottleneck (one thread at 100%, Postgres at about 13% of a core), consistent with CPU-bound Node work per request rather than the database. Not profiled: I did not take a CPU profile, so the split between Sequelize hydration and JSON serialization is UNVERIFIED.

Note the measured conclusion is conditional on the table being populated. If the second agent expects the ranking to be computed on the fly from persons, competences and applications (the data the seed also provides), that is a different endpoint than the one that exists today.

## Candidate fixes, ranked by expected impact

1. Remove the global rate limit as a throughput ceiling (or exempt/raise it for authenticated company users): today a single client gets 60 requests per minute and then 429s, which dominates every real-world number. Biggest effect, but it is a policy decision, not a code optimization.
2. Cut Node-side per-row cost: query with `raw: true` (or `attributes` limited to what the client needs, no duplicate `person_id`/`vacancy_id` aliases) so Sequelize does not build 50 model instances, and let the controller serialize plain objects. Expected to move the 1000 req/s ceiling and the 2.7 ms Node share the most; needs a profile to size it.
3. Cache the top-N per vacancy in Redis (already running for the app) with invalidation on match upsert, or add `ETag`/`Cache-Control` for the ranking. Removes the DB hop and the hydration for repeated reads of hot vacancies; adds invalidation complexity, so only worth it if the ceiling in 2 is not enough.

Not worth doing for this endpoint: new indexes (the composite index already gives a 53-buffer plan) and batching (there is no N+1).

## Not verified

- Cause of the one degraded 500 req/s run.
- Split of the Node time between Sequelize and serialization (no CPU profile).
- Behaviour with a cold OS/Postgres cache (the run used a warm cache; the small vacancy's first EXPLAIN showed 20 disk reads at 1.8 ms).
- Realistic score distribution: seeded scores are uniform random, not computed by the matching service.
- Typecheck, unit tests and CI were not run: no source was modified.
