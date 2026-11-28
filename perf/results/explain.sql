-- HOT vacancy (10k matches)
EXPLAIN (ANALYZE, BUFFERS) SELECT id, person_id, vacancy_id, match_score, score_breakdown, matched_competences_count, required_competences_count, total_competences_count, calculated_at, created_at, updated_at FROM candidate_vacancy_matches WHERE vacancy_id = '3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a' AND match_score >= 0 ORDER BY match_score DESC LIMIT 50;
-- SMALL vacancy (486 matches)
EXPLAIN (ANALYZE, BUFFERS) SELECT id, person_id, vacancy_id, match_score, score_breakdown, matched_competences_count, required_competences_count, total_competences_count, calculated_at, created_at, updated_at FROM candidate_vacancy_matches WHERE vacancy_id = '2db19baf-3673-64bb-9b29-81a5a3aa987e' AND match_score >= 0 ORDER BY match_score DESC LIMIT 50;
-- HOT, planner without the composite index (what a seq scan would cost)
BEGIN; SET LOCAL enable_indexscan=off; SET LOCAL enable_bitmapscan=off;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, person_id, vacancy_id, match_score, score_breakdown, matched_competences_count, required_competences_count, total_competences_count, calculated_at, created_at, updated_at FROM candidate_vacancy_matches WHERE vacancy_id = '3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a' AND match_score >= 0 ORDER BY match_score DESC LIMIT 50;
ROLLBACK;
