# Recompute of a vacancy's matches on `PUT /vacancies/:id/competence-requirements`

Branch `perf/matching-ranking`, measured 2026-11-28. Decision record: [`docs/adr/0001-batch-match-recompute.md`](../../docs/adr/0001-batch-match-recompute.md).

## Result

Hot vacancy `3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a` (10,000 applicants), PUT with the vacancy's current four requirements. Median of 3 runs, app restarted before each run.

| version | commit | wall time (median; runs) | SQL statements | peak RSS (median; runs) |
| ------- | ------ | ------------------------ | -------------- | ----------------------- |
| naive loop of `calculateMatch` | `daaf216` (+ `5f169f6`) | 31.4 s (28.7, 31.4, 37.4) | 40,010 | 288 MB (294,096 / 295,304 / 297,460 KB) |
| batched, one transaction | `cd6dbd3` | 4.0 s (1.6, 4.0, 4.5) | 61 | 281 MB (287,552 / 290,816 / 287,112 KB) |

About 7.9x faster on the median and 656x fewer statements. The batched wall time is noisy (1.6 to 4.5 s) because the machine was shared and loaded (load average about 6.7); the naive and batched statement counts were identical in every run. Peak RSS is `VmHWM` of the Node process, which starts at about 190 to 213 MB, so the recompute itself adds roughly 80 to 90 MB in both versions; memory is not what the batching buys.

Statements per version: naive is 4 per applicant (person graph, vacancy graph, select, insert/update on `candidate_vacancy_matches`) = 40,000, plus 10 for the request itself. Batched is, per 1,000-applicant chunk, one select each on `persons`, `person_competences`, `person_experiences`, `person_formations` and one `INSERT ... ON CONFLICT`, so 10 chunks = 50, plus the request itself (11).

## Machine and data

Intel Core i7-13650HX (20 logical cores), 30 GB RAM, Postgres 16.15 in Docker (default config), Redis 7, Node 24 single process, all on the same machine, not idle. Data: the seed described in `baseline.md` (about 1M applications, 10,000 on the hot vacancy). Absolute numbers are indicative; compare the two rows, which ran back to back on the same machine.

## Method

`perf` script outside the tree (scratchpad), per run:

1. start `node -r perf/no-throttle.js dist/main` on port 5056 against the seeded database (build of the commit under test);
2. sign in as the company that owns the vacancy, `GET` its requirements and use them as the PUT body, so the data stays unchanged;
3. `ALTER SYSTEM SET log_min_duration_statement=0` and reload; record the epoch;
4. time the PUT with `curl -w %{time_total}`; reset the setting with `ALTER SYSTEM RESET` and reload (verified `-1` afterwards);
5. count statements in the Postgres container log since the epoch (`LOG: duration: ... statement|execute`), which includes `BEGIN`/`COMMIT`;
6. read `VmHWM` from `/proc/<pid>/status`, then kill the process.

Notes found while measuring:

- Before this work the ownership check of the PUT loaded the whole vacancy graph (applications x matches join). On the hot vacancy that join produced about 100M rows and filled the disk with Postgres temp files, so the PUT could not run at all. The check now reads only `id` and `company_id` (commit `5f169f6`); both rows above include that fix.
- The seeded hot vacancy belongs to `company2@seleto.test`, not to `perf-company@seleto.test`; the other user gets 404.

## Correctness

- Unit equivalence test (`matching.service.spec.ts`): for four persons (no data, junior, senior with open-ended experience and unrelated competence, experience only) and three vacancies (senior on-site with salary, entry remote, no requirements) the batch rows equal what `calculateMatch` upserts (all fields except the timestamp), with a frozen clock.
- Real data: after a batched PUT that dropped one requirement (so every score changed), 20 applicants chosen by `md5(person_id)` order were compared to a fresh `POST /matching/calculate/:personId/:vacancyId`: 20 equal, 0 different (score and counts exact, breakdown within 1e-6). The comparer was shown to report DIFF on a seeded bad input. The vacancy's requirements were restored afterwards.
