# Seleto backend threat model

STRIDE-style threat model for the Seleto backend (NestJS API, PostgreSQL, Redis, SES SMTP).
Code references (`file:line`) were taken at the head of the `security/rate-limit` branch, cut from
`main` at `e4d1225`, and describe the code before the other milestone 4 fixes land unless a row says
"mitigated in milestone 4".

Status values:

- **Mitigated in milestone 4**: fixed by milestone 4 (multi-tenant security).
- **Mitigated**: already handled before milestone 4.
- **Mitigated by the ownership pass**: ownership enforced on the remaining routes, after milestone 4. Rows
  T-07 to T-11 keep the references they were reported with.
- **Open**: known, not fixed. Severity is the reviewer's estimate (High, Medium, Low).

## 1. Assets

| Asset | Where it lives | Why it matters |
| --- | --- | --- |
| Candidate PII (name, CPF, phone, address, work experience, education) | `persons`, `phones`, `addresses` tables | Personal data under LGPD; leaks are reportable |
| Company data (CNPJ, vacancies, process templates, applications, pipeline) | `companies`, `vacancies`, `applications`, templates | Competitive data; must stay inside one tenant |
| Credentials (password hashes, reset secrets, JWTs, `JWT_SECRET`, SMTP and AWS keys) | `users`, `secrets` tables, environment, CI | Account takeover and impersonation |
| Match scores (candidate to vacancy ranking) | `candidate_vacancy_matches` | Reveals how a company ranks people and how a candidate fares |

## 2. Actors

| Actor | Capability |
| --- | --- |
| Anonymous user | Reaches only `@Public()` routes and the network edge. Can script requests. |
| Candidate (PERSON) | Holds a JWT with `type: PERSON`, `profileId` = person id. |
| Company recruiter (COMPANY) | Holds a JWT with `companyId`. Owns vacancies and reads applications for them. |
| Another tenant | A legitimate COMPANY or PERSON account acting against someone else's data (the main adversary of milestone 4). |
| Operator | Deploys the service, holds environment secrets, reads logs and the database. |

## 3. Trust boundaries

```
 TB1  Internet  ->  API edge (helmet, CORS, rate limit, ValidationPipe)
 TB2  Anonymous ->  Authenticated session (AuthGuard, JWT)
 TB3  Authenticated user  ->  Tenant data (company and person scoping in controllers/services)
 TB4  API  ->  PostgreSQL, Redis, SES SMTP, S3
 TB5  Operator / CI / git history  ->  Secrets and deployment
```

Request pipeline (global guards run in module import order, see `src/app.module.ts:38`):
`RateLimitGuard` -> `AuthGuard` -> `ValidationPipe` -> controller -> service -> Sequelize.
`CompanyContextMiddleware` runs before the guards.

## 4. Threats per boundary

### TB1: Internet to API edge

| ID | STRIDE | Threat | Reference | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| E-01 | S | Credential stuffing and brute force on signin, signup, refresh and the password-reset routes | `src/domain/auth/auth.controller.ts:31-71`, `src/shared/throttling/rate-limit.guard.ts:27` | Mitigated in milestone 4: strict 5 requests/min per IP on those routes (`RATE_LIMIT_AUTH_LIMIT`) | n/a |
| E-02 | D | Request floods from one client | `src/infrastructure/config/limit.module.ts`, `rate-limit.guard.ts:57-70` | Mitigated in milestone 4: 300/min per authenticated user, 60/min per IP when anonymous; `/health` and `/docs` skipped; 429 carries `Retry-After` | n/a |
| E-03 | D | Throttler counters are in process memory. With N instances the effective limit is N times higher and counters reset on restart | `src/infrastructure/config/limit.module.ts` | Open: needs shared storage (Redis) before running more than one instance | Medium |
| E-04 | D | `trust proxy` is not set, so behind a load balancer `req.ip` is the proxy address and every anonymous client shares one budget (or, if enabled carelessly, `X-Forwarded-For` becomes spoofable) | `src/main.ts` (no `trust proxy`), `rate-limit.guard.ts:23` | Open: configure the proxy hop count when deploying | Medium |
| E-05 | D | Match recompute for a vacancy is synchronous inside the request: a large candidate pool ties up the request and the database | `src/domain/matching/matching.service.ts:40-60` | Open | Medium |
| E-06 | T | Mass assignment: `ValidationPipe` has no `whitelist` or `forbidNonWhitelisted`, and some handlers take `any` bodies, so unexpected fields reach services and models | `src/main.ts:26-30`, `src/domain/templates/process-template.controller.ts:73` | Open (owner fields are now dropped from update bodies; the rest still passes) | Medium |
| E-07 | I | CORS defaults to `*` with `credentials: true`, and a rejected origin raises an error (500) instead of a clean refusal. Tokens travel in a header, not a cookie, which limits the impact | `src/main.ts:16-17`, `src/main.ts:44-65` | Open | Low |
| E-08 | I | Swagger UI at `/docs` is public in every environment and lists all routes and schemas | `src/main.ts:33` | Open | Low |
| E-09 | D | `/health` requires a JWT (`@Authorized()`), so load balancers and orchestrators cannot probe it anonymously | `src/infrastructure/health/health.controller.ts:22` | Open | Low |
| E-10 | I | Missing security headers: `helmet()` is applied | `src/main.ts:35` | Mitigated | n/a |

### TB2: Anonymous to authenticated session

| ID | STRIDE | Threat | Reference | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| A-01 | S | Forged or tampered JWT. Tokens are verified with `JWT_SECRET` (required by the config schema). The rate limiter also verifies the token before using its subject as a key, so a forged token cannot rotate the tracker key | `src/domain/auth/guard/auth.guard.ts:46`, `rate-limit.guard.ts:73-86`, `src/infrastructure/config/config.module.ts:79` | Mitigated | n/a |
| A-02 | S | Access and refresh tokens were interchangeable. They now carry a `typ` claim, the guard accepts only `access` and `/auth/refresh` only `refresh`. Both still share one signing secret, so a separate refresh secret would be stronger, and refresh tokens are still not stored or revoked (A-03) | `src/domain/auth/auth.service.ts:79`, `:213`, `src/domain/auth/guard/auth.guard.ts:46` | Interchangeability fixed; shared secret remains | High |
| A-03 | S/R | No revocation: `logout` is a no-op, refresh tokens are never stored or rotated (the refresh-token and password-reset repositories exist but nothing calls them), refresh does not detect reuse, and a password reset does not invalidate issued tokens | `src/domain/auth/auth.service.ts:293-298`, `src/domain/auth/auth.module.ts:50-57` | Open | High |
| A-04 | S | Sign-in issues a 1 day access token while the response reports `expiresIn: 3600`; refresh issues 1 hour. The TODO says the expiry is meant to go away | `src/domain/auth/auth.service.ts:78-80`, `:251-253` | Open | Low |
| A-05 | S | Password reset secret has no expiry: the `secrets` row stores the value in plain text with no expiry column, so a leaked or old email link works until used. Strict rate limiting (milestone 4) now bounds guessing, and the secret is 128 bits of randomness | `src/domain/secret/secret.service.ts:20-27,45`, `src/domain/secret/secret.model.ts` | Open (guessing mitigated in milestone 4) | Medium |
| A-06 | S | `JWT_SECRET` handling: any non-empty string passes validation (no minimum length), `.env.example` ships a trivial value, one secret signs both token types, and there is no key id or rotation path | `src/infrastructure/config/config.module.ts:79`, `.env.example` | Open | Medium |
| A-07 | I | Account enumeration: forgot-password answers 404 for an unknown email, signup answers 409 for a known one, and signin skips the bcrypt comparison for an unknown email (timing difference) | `src/domain/auth/auth.service.ts:158`, `:111`, `:38-41` | Open | Medium |
| A-08 | S | No password policy: signup and reset accept any non-empty string; the email field is not validated as an email | `src/domain/auth/dto/signup.dto.ts:11-18`, `src/domain/auth/dto/reset-password.dto.ts:8` | Open | Medium |
| A-09 | I | Plain-text credentials in debug logs: the signin and signup controllers log the whole DTO, including the password, and `.env.example` enables the debug level | `src/domain/auth/auth.controller.ts:35`, `:45`, `.env.example` | Mitigated in milestone 4 (the controllers log no DTO; a unit test asserts the password never reaches the logger) | High |
| A-10 | I | `console.error(e)` on every invalid token prints stack traces and lets a client fill logs | `src/domain/auth/guard/auth.guard.ts:52` | Open | Low |
| A-11 | T | Signup with a duplicate CNPJ returns 500. The user and its profile are written in one transaction, so the failed attempt leaves nothing behind and can be retried | `src/domain/auth/auth.service.ts` (`signUp`) | Partly mitigated: the status code is still 500 | Low |
| A-12 | T | A model maps `created_at` incorrectly (the `created_at` model bug), so timestamps can be wrong or missing | models using `createdAt` columns, for example `src/domain/matching` and `src/domain/applications/application.model.ts:53` | Open | Low |
| A-13 | S | `AppModule` provides a bare `JwtService` without the secret configuration. It is unused today but would sign or verify with no key if injected by mistake | `src/app.module.ts:62` | Open | Low |

### TB3: Authenticated user to tenant data

| ID | STRIDE | Threat | Reference | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| T-01 | I | A recruiter lists best candidates (with PII and match scores) of a vacancy owned by another company | `src/domain/vacancies/vacancy.controller.ts:75`, `:85` | Mitigated in milestone 4: scoped to the owning company | n/a |
| T-02 | I | `GET /vacancies/:id` returns another tenant's vacancy | `src/domain/vacancies/vacancy.controller.ts:38` | Mitigated in milestone 4: scoped to the owning company | n/a |
| T-03 | S/E | The tenant was taken from the client-controlled `companyid` header, so any caller could act as any company | `src/shared/middlewares/company-context.middleware.ts:9` | Mitigated in milestone 4: the company context comes from the JWT | n/a |
| T-04 | T | `DELETE /persons/:id/competences/:competenceId` removed a competence from any person | `src/domain/persons/person.controller.ts:79` | Mitigated in milestone 4: owner checked | n/a |
| T-05 | T/E | Any account could write global competences, which feed every match score | `src/domain/competences/competence.controller.ts:48-70` | Mitigated in milestone 4: company accounts only | n/a |
| T-06 | S | `POST /applications` accepted an `applicantId` that is not the caller, so a user could apply on behalf of someone else | `src/domain/applications/application.controller.ts:51` | Mitigated in milestone 4: 403 when `applicantId` is not the caller | n/a |
| T-07 | I/T | Person read, update and delete take any id from any authenticated user, exposing candidate PII | `src/domain/persons/person.controller.ts:46`, `:52`, `:58`, `:123` | Mitigated by the ownership pass: the person, or a company that received their application | n/a |
| T-08 | I/T | User read and delete take any id: `GET /users/:id`, `DELETE /users/:id` | `src/domain/users/users.controller.ts:64`, `:138` | Mitigated by the ownership pass: only the account itself | n/a |
| T-09 | T | Company update, delete and status change take any id from any authenticated user | `src/domain/companies/company.controller.ts:73`, `:80`, `:88` | Mitigated by the ownership pass: only the company itself | n/a |
| T-10 | I/E | Matching routes (calculate, recalculate, list by vacancy or person, best) have no ownership check, so match scores and the recompute trigger are open to any caller | `src/domain/matching/matching.controller.ts:11-52` | Mitigated by the ownership pass: the owning company, or the matched person | n/a |
| T-11 | I/T | Application update and delete, applicant application list, phones, addresses, steps and templates by id: ownership not verified in this review | `src/domain/applications/application.controller.ts:59`, `:67`, `:82`, `src/domain/phones/phone.controller.ts`, `src/domain/addresses/address.controller.ts` | Mitigated by the ownership pass: audited route by route in [route-ownership.md](route-ownership.md) | n/a |
| T-12 | E | No role or permission enforcement: `PermissionGuard` exists but is not registered anywhere, and `RoleController` handlers have undecorated parameters, so role routes neither read input nor authorize | `src/shared/guards/permission.guard.ts`, `src/domain/roles/role.controller.ts:12-40` | Open | Medium |
| T-13 | R | No audit trail of who changed what (only debug logs) | whole API | Open | Low |
| T-14 | I | Vacancy list and detail responses carried every application (resume, cover letter) and match score to any candidate, and the applicant's own application list carried the other candidates' scores | `src/domain/vacancies/repositories/vacancy.sequelize.repository.ts`, `src/domain/applications/repositories/application.sequelize.repository.ts` | Mitigated by the ownership pass: only the owning company receives them | n/a |
| T-15 | I | Person profile responses joined the user row, password hash included | `src/domain/persons/repositories/person.sequelize.repository.ts` | Mitigated by the ownership pass: the hash is excluded from the join | n/a |

### TB4: API to PostgreSQL, Redis, SES, S3

| ID | STRIDE | Threat | Reference | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| D-01 | I | SQL injection: all data access goes through Sequelize models and bound parameters | `src/domain/**/repositories` | Mitigated (not exhaustively reviewed) | n/a |
| D-02 | I | Passwords are stored as bcrypt hashes with 12 rounds | `src/domain/auth/auth.service.ts:278-281` | Mitigated | n/a |
| D-03 | D | Welcome email failure is swallowed, but a failed reset email in forgot-password propagates as a 500 | `src/domain/auth/auth.service.ts:134-143`, `:168-174` | Open | Low |

### TB5: Operator, CI and git history

| ID | STRIDE | Threat | Reference | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| O-01 | I | The SES SMTP credential was committed in the past and remains in git history. It must be rotated by the repository owner; removing it from the tree is not enough | git history | Open: owner action required | High |

## 5. Summary

| Status | Count |
| --- | --- |
| Mitigated in milestone 4 | 8 |
| Mitigated (pre-existing) | 4 |
| Mitigated by the ownership pass | 7 |
| Open | 23 |

Open items by severity:

| Severity | Count |
| --- | --- |
| High | 4 |
| Medium | 10 |
| Low | 9 |

The milestone 4 rate-limit design is documented in `src/shared/throttling/rate-limit.guard.ts`: authenticated
requests are keyed by the verified JWT subject, anonymous requests by IP, and the strict per-IP limit is
declared with `@StrictRateLimit()`. Limits are read from `RATE_LIMIT_TTL_MS`, `RATE_LIMIT_USER_LIMIT`,
`RATE_LIMIT_ANONYMOUS_LIMIT` and `RATE_LIMIT_AUTH_LIMIT`.
