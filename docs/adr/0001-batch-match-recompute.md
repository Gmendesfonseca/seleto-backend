# 0001. Batched, synchronous recompute of matches when requirements change

Status: accepted (2026-11-28)

## Context

`GET /vacancies/:id/best-candidates` reads the precomputed table `candidate_vacancy_matches`. Scores were written only by `MatchingService.calculateMatch`, called when an application is created. `PUT /vacancies/:id/competence-requirements` replaced the requirements without recomputing, so the ranking of every existing applicant went stale. A per-match `calculateMatch` costs 4 statements and 7 to 10 ms warm, so doing it for a vacancy with 10,000 applicants is 40,000 statements.

## Decision

- The PUT recomputes the matches of every application of the vacancy, synchronously, in the same request.
- Requirement replacement and recompute run in one database transaction: a failed recompute rolls the new requirements back, so requirements and scores cannot disagree.
- Scoring is a pure function (`src/domain/matching/match-scoring.ts`) used by both `calculateMatch` and the batch path, so they cannot drift. An equivalence test compares them.
- The batch path loads the requirements once, loads persons, competences, experiences and formations for 1,000 applicants per chunk with `IN`, scores in memory and upserts each chunk with one `INSERT ... ON CONFLICT (person_id, vacancy_id) DO UPDATE`. The unique index on `(person_id, vacancy_id)` already exists in the migration.
- Applicants whose person row was soft-deleted are skipped (the single path answers 404 for them).

Measured on the hot vacancy (10,000 applicants), median of 3: 31.4 s and 40,010 statements for the naive loop, 4.0 s and 61 statements batched. See `perf/results/recompute.md`.

## Alternatives

- Naive loop over `calculateMatch`: simplest, reuses the existing code, but 8x slower and 656x more statements; it holds a request open for 30 s or more and was kept only as the baseline.
- Scoring in SQL only (one `INSERT ... SELECT`): fastest, but duplicates the scoring rules in SQL and they would drift from the TypeScript used on application creation.
- Queue now (background job, 202 Accepted): the right shape for large vacancies, but it needs job infrastructure, status reporting and a stale-ranking window; it is planned for the async milestone.

## Consequences

- PUT latency grows with the number of applicants: about 4 s at 10,000 (1.6 to 4.5 s observed), roughly linear beyond that. The request and one transaction stay open for that time; requests may hit proxy timeouts at much larger vacancies.
- The transaction holds row locks on that vacancy's match rows until commit, so concurrent application creation for the same vacancy waits.
- The vacancy ownership check no longer loads the vacancy graph (it joined applications x matches and could exhaust disk on large vacancies).
- Known quirk kept for parity, not fixed here: the education score reads `degree_type`, which `PersonFormation` does not have (the attribute is `degree`), so it only distinguishes "has formations" (75) from "none" (60).

## Follow-ups (out of scope)

- Recompute when a candidate's competences change.
- Rate limit on the endpoint (the global throttler of 60 requests/minute per IP).
- Tenant scoping of `best-candidates` (any signed-in user can read any vacancy's ranking).
- Move the recompute to a queue (async milestone) and return before it finishes.
- Fix the education scoring field (`degree` vs `degree_type`).
