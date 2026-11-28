-- Deterministic bulk seed for the matching-ranking perf baseline.
-- Re-runnable: truncates the involved tables first. Run via perf/seed/run.sh.
\set ON_ERROR_STOP on
\timing on

CREATE EXTENSION IF NOT EXISTS pgcrypto;
SELECT setseed(0.42);

-- Volume knobs
\set n_persons 200000
\set n_companies 20
\set n_vacancies 2000
\set n_competences 50
\set n_hot 3
\set hot_apps 10000
\set other_apps 486

TRUNCATE candidate_vacancy_matches, applications, vacancy_competence_requirements, vacancies,
         person_competences, person_experiences, person_formations, persons, companies,
         competences, users RESTART IDENTITY CASCADE;

-- Deterministic ids: md5('<kind>:<n>')::uuid
CREATE OR REPLACE FUNCTION pg_temp.did(kind text, n bigint) RETURNS uuid
LANGUAGE sql IMMUTABLE AS $$ SELECT md5(kind || ':' || n)::uuid $$;

-- One bcrypt hash shared by every seeded user. Password: Perf#12345
CREATE TEMP TABLE _pw AS SELECT crypt('Perf#12345', gen_salt('bf', 10)) AS h;

-- Users: 1 perf company user + (n_companies-1) other company users + n_persons person users
INSERT INTO users (id, name, email, username, password, status, type, is_verified, created_at, updated_at)
SELECT pg_temp.did('cuser', c), 'Company ' || c,
       CASE WHEN c = 1 THEN 'perf-company@seleto.test' ELSE 'company' || c || '@seleto.test' END,
       CASE WHEN c = 1 THEN 'perfcompany' ELSE 'company' || c END,
       (SELECT h FROM _pw), 'ACTIVE', 'COMPANY', true, timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_companies) c;

INSERT INTO users (id, name, email, username, password, status, type, is_verified, created_at, updated_at)
SELECT pg_temp.did('puser', p), 'Person ' || p, 'person' || p || '@seleto.test', 'person' || p,
       (SELECT h FROM _pw), 'ACTIVE', 'PERSON', true, timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_persons) p;

INSERT INTO companies (id, cnpj, user_id, created_at, updated_at)
SELECT pg_temp.did('company', c), lpad(c::text, 14, '0'), pg_temp.did('cuser', c),
       timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_companies) c;

INSERT INTO persons (id, cpf, user_id, created_at, updated_at)
SELECT pg_temp.did('person', p), lpad(p::text, 11, '0'), pg_temp.did('puser', p),
       timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_persons) p;

-- Global competences (company_id NULL)
INSERT INTO competences (id, name, description, company_id, created_at, updated_at)
SELECT pg_temp.did('competence', k), 'Competence ' || lpad(k::text, 2, '0'), 'Global competence ' || k,
       NULL, timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(0, :n_competences - 1) k;

-- Person competences: 5 distinct per person (stride 9 is coprime with 50)
INSERT INTO person_competences (id, person_id, competence_id, proficiency_level, years_of_experience,
                                created_at, updated_at)
SELECT pg_temp.did('pc', (p - 1) * 5 + k), pg_temp.did('person', p),
       pg_temp.did('competence', ((p * 7) + k * 9) % :n_competences),
       (ARRAY['beginner','intermediate','advanced','expert'])[1 + floor(random() * 4)::int]::enum_person_competences_proficiency_level,
       floor(random() * 12)::int,
       timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_persons) p, generate_series(0, 4) k;

-- Experiences: 0..3 per person (mean ~1.5), formations: 0..1
INSERT INTO person_experiences (id, person_id, company_name, position, start_date, end_date, is_current,
                                location, created_at, updated_at)
SELECT pg_temp.did('exp', p * 10 + k), pg_temp.did('person', p), 'Employer ' || (p % 500), 'Engineer',
       d.s, CASE WHEN k = 1 AND p % 3 = 0 THEN NULL ELSE d.s + ((1 + floor(random() * 4)) * interval '1 year') END,
       (k = 1 AND p % 3 = 0), 'City ' || (p % 40), timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_persons) p
CROSS JOIN LATERAL generate_series(1, p % 4) k
CROSS JOIN LATERAL (SELECT timestamptz '2012-01-01' + (k * 900 + (p % 200)) * interval '1 day' AS s) d;

INSERT INTO person_formations (id, person_id, institution_name, degree, field_of_study, start_date, end_date,
                               is_current, location, created_at, updated_at)
SELECT pg_temp.did('form', p), pg_temp.did('person', p), 'University ' || (p % 100),
       (ARRAY['HIGH_SCHOOL','TECHNICAL','BACHELOR','MASTER','DOCTORATE'])[1 + p % 5]::enum_person_formations_degree,
       'Field ' || (p % 30), timestamptz '2008-01-01', timestamptz '2012-01-01', false, 'City ' || (p % 40),
       timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_persons) p WHERE p % 5 <> 0;

-- Vacancies. rn 1..n_hot are the hot ones.
INSERT INTO vacancies (id, title, description, location, salary_min, salary_max, currency, type, contract,
                       work_mode, level, status, publication_date, area, company_id, created_at, updated_at)
SELECT pg_temp.did('vacancy', v), 'Vacancy ' || v, 'Description of vacancy ' || v, 'City ' || (v % 40),
       3000 + (v % 10) * 1000, 6000 + (v % 10) * 2000, 'BRL',
       'full_time', (ARRAY['clt','pj','freelance'])[1 + v % 3]::enum_vacancies_contract,
       (ARRAY['remote','hybrid','onsite'])[1 + v % 3]::enum_vacancies_work_mode,
       (ARRAY['entry','junior','mid','senior','lead'])[1 + v % 5]::enum_vacancies_level,
       'published', timestamptz '2026-01-01', 'Area ' || (v % 10),
       pg_temp.did('company', 1 + v % :n_companies),
       timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_vacancies) v;

-- Requirements: 3..6 per vacancy over the global competences (stride 7 is coprime with 50)
INSERT INTO vacancy_competence_requirements (id, vacancy_id, competence_id, priority, minimum_years_experience,
                                             weight, created_at, updated_at)
SELECT pg_temp.did('vcr', v * 10 + k), pg_temp.did('vacancy', v),
       pg_temp.did('competence', (v * 3 + k * 7) % :n_competences),
       (ARRAY['required','preferred','nice_to_have'])[1 + k % 3]::enum_vacancy_competence_requirements_priority,
       k % 5, 1 + k % 3, timestamptz '2026-01-01', timestamptz '2026-01-01'
FROM generate_series(1, :n_vacancies) v
CROSS JOIN LATERAL generate_series(0, 2 + v % 4) k;

-- Applications: hot vacancies get hot_apps each, the rest other_apps each. Applicants are distinct per vacancy.
CREATE TEMP TABLE _apps AS
SELECT v, j, 1 + ((v * 7919::bigint + j * 37::bigint) % :n_persons) AS p
FROM generate_series(1, :n_vacancies) v
CROSS JOIN LATERAL generate_series(1, CASE WHEN v <= :n_hot THEN :hot_apps ELSE :other_apps END) j;

INSERT INTO applications (id, applicant_id, vacancy_id, status, created_at, updated_at)
SELECT pg_temp.did('app', v * 100000 + j), pg_temp.did('person', p), pg_temp.did('vacancy', v),
       (ARRAY['pending','reviewing','approved','rejected','interview','withdrawn'])[1 + (v + j) % 6]::enum_applications_status,
       timestamptz '2026-01-01' + (j % 300) * interval '1 hour', timestamptz '2026-01-01'
FROM _apps;

-- Precomputed match per application: this is the table the best-candidates endpoint reads.
INSERT INTO candidate_vacancy_matches (id, person_id, vacancy_id, match_score, score_breakdown,
                                       matched_competences_count, required_competences_count,
                                       total_competences_count, calculated_at, created_at, updated_at)
SELECT pg_temp.did('match', v * 100000 + j), pg_temp.did('person', p), pg_temp.did('vacancy', v), s.score,
       jsonb_build_object('competence_match', round((s.score * 0.9)::numeric, 2),
                          'experience_match', round((s.score * 1.05)::numeric, 2),
                          'education_match', 100, 'location_match', 70, 'salary_match', 80),
       1 + (p % 4), 1 + (p % 3), 3 + (v % 4),
       timestamptz '2026-01-02', timestamptz '2026-01-02', timestamptz '2026-01-02'
FROM _apps
CROSS JOIN LATERAL (SELECT round((random() * 100 + 0 * _apps.j)::numeric, 2) AS score) s;

DROP TABLE _apps;
ANALYZE;

\echo '--- row counts'
SELECT 'users' t, count(*) FROM users UNION ALL SELECT 'companies', count(*) FROM companies
UNION ALL SELECT 'persons', count(*) FROM persons UNION ALL SELECT 'competences', count(*) FROM competences
UNION ALL SELECT 'person_competences', count(*) FROM person_competences
UNION ALL SELECT 'person_experiences', count(*) FROM person_experiences
UNION ALL SELECT 'person_formations', count(*) FROM person_formations
UNION ALL SELECT 'vacancies', count(*) FROM vacancies
UNION ALL SELECT 'vacancy_competence_requirements', count(*) FROM vacancy_competence_requirements
UNION ALL SELECT 'applications', count(*) FROM applications
UNION ALL SELECT 'candidate_vacancy_matches', count(*) FROM candidate_vacancy_matches;

\echo '--- hot vacancies (id, applications) and one small vacancy'
SELECT v.id, v.title, (SELECT count(*) FROM applications a WHERE a.vacancy_id = v.id) AS applications
FROM vacancies v WHERE v.title IN ('Vacancy 1', 'Vacancy 2', 'Vacancy 3', 'Vacancy 100');
\echo 'Login: perf-company@seleto.test / Perf#12345'
