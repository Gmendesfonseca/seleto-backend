# Seleto — Backend

[![CI](https://github.com/Gmendesfonseca/seleto-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/Gmendesfonseca/seleto-backend/actions/workflows/ci.yml)

Recruitment and selection platform (ATS) API. Companies open vacancies, define the hiring process as configurable steps, and rank applicants with a weighted candidate–vacancy match score.

## Run it

Needs Docker with Compose v2 and network access (the build clones four pinned repos, [seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications), [seleto-mfe](https://github.com/Gmendesfonseca/seleto-mfe), [seleto-marketplace](https://github.com/Gmendesfonseca/seleto-marketplace) and [seleto-ledger](https://github.com/Gmendesfonseca/seleto-ledger)). Everything binds to `127.0.0.1` in the 15xxx range, so it does not clash with a local Postgres, Redis or dev server.

```bash
docker compose -f compose.demo.yaml up -d --build --wait   # API, ranking UI, Mailpit, Jaeger, notifications service, gig marketplace with its fake PSP and outbox relay, Go ledger; migrated and seeded
scripts/demo-smoke.sh                               # curls every link in the tour below, checks the email and the trace
scripts/demo-marketplace.sh                         # gig -> bid -> accept -> fund with real Seleto tokens; one funded escrow despite duplicate webhooks
scripts/demo-ledger.sh                              # fund -> release, then the double-entry ledger: balances, a replayed event, a kill and restart
scripts/demo-payouts.sh                             # the other endings: a payout, a dispute refunded by the candidate, a dispute released by the company
(cd e2e-demo && npm ci && npx playwright install chromium && npx playwright test)   # the same flow in a browser, signed in
```

Changing the code instead? See [docs/development.md](docs/development.md). The whole system can also run on a local kind cluster, with Argo CD and an observability stack, via [seleto-platform](https://github.com/Gmendesfonseca/seleto-platform).

## System

```mermaid
flowchart LR
    MFE["seleto-mfe<br/>ranking UI"] -->|HTTP| API
    subgraph BE["seleto-backend"]
        API["NestJS API"]
        PG[("Postgres<br/>app tables + outbox_events")]
        RELAY["Outbox relay"]
        API -->|"one transaction"| PG
        PG -->|"poll unpublished"| RELAY
    end
    RELAY --> SQS[["SQS queue"]]
    SQS --> N["seleto-notifications<br/>(Elixir)"]
    N -->|SMTP| MAIL["Mailpit"]
    N -->|"Phoenix Channel"| MFE
    MFE -.->|"Seleto access token"| MKT
    subgraph MP["seleto-marketplace"]
        MKT["Rails API<br/>gigs, bids, escrow"]
        PSP["Fake PSP"]
        MKT -->|"fund escrow"| PSP
        PSP -->|"signed webhook"| MKT
    end
    MKT -->|"outbox relay: escrow events"| SQS2[["SQS queue"]]
    SQS2 --> L["seleto-ledger<br/>(Go, double-entry)"]
    L --> LDB[("Ledger Postgres")]
    API -.->|traces| J["Jaeger"]
    RELAY -.->|traces| J
    N -.->|traces| J
```

[seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications) owns the candidate emails and the live status socket; [seleto-mfe](https://github.com/Gmendesfonseca/seleto-mfe) is the ranking UI; [seleto-marketplace](https://github.com/Gmendesfonseca/seleto-marketplace) is a Rails gig marketplace that has no users of its own and verifies the access tokens this API issues (`JWT_SECRET`), with a fake PSP that sends it signed, repeated webhooks. It covers gigs, bids, accepting a bid, funding the escrow and releasing it. [seleto-ledger](https://github.com/Gmendesfonseca/seleto-ledger) is a Go service that consumes the marketplace's funded and released events from a second SQS queue (through the marketplace's own outbox relay) and posts them as balanced double-entry entries, once per event id (HTTP on port 15401). The UI never talks to the ledger: the marketplace reads balances from it server-side and serves them at `GET /gigs/:id/balances`. Paying the candidate out to a bank is not built. The dotted edge is the token a client would send, not a wired UI. One request is one Jaeger trace across the API, the queue and the Elixir service.

## What is demonstrated

- **Batched match recompute:** 10,000 applicants re-scored in 4.0 s with 61 SQL statements, down from 31.4 s and 40,010 ([results](perf/results/recompute.md)).
- **Rust scorer, measured and not adopted:** a napi-rs batch scorer behind `MATCHING_ENGINE` is 6x to 12x faster at scoring but 2.8x slower called from Node, and scoring is under 6% of the recompute, so the default stays `ts` ([results](perf/results/rust-scorer.md), [ADR 0007](docs/adr/0007-rust-batch-scorer.md)).
- **Tenant isolation:** every route is listed with who may call it in the [route ownership inventory](docs/security/route-ownership.md). An IDOR e2e suite calls each protected one as an intruder and as the owner, and fails when a new route is not listed.
- **Async with tracing:** status change → transactional outbox → relay → SQS → email from the Elixir service, one Jaeger trace end to end.

> CI runs on every push and pull request: typecheck, lint, unit and e2e tests (counts in each run's job summary on the [Actions page](https://github.com/Gmendesfonseca/seleto-backend/actions/workflows/ci.yml)), the OpenAPI check, `terraform test`, a gitleaks scan of the full git history (the checkout uses `fetch-depth: 0`) and the reviewer demo with its smoke, marketplace, ledger and chaos scripts.

## Reviewer tour

| Link | What to look at |
|---|---|
| [Swagger UI](http://localhost:15000/docs) | The OpenAPI contract (`openapi.json`, checked by `npm run openapi:check`). Get a token from `POST /auth/signin` with the demo login below, click Authorize and try `GET /vacancies/{id}/best-candidates` |
| [Ranking UI](http://localhost:15173) | The micro-frontend from [seleto-mfe](https://github.com/Gmendesfonseca/seleto-mfe): a Vite host with a sign-in page, loading an Rsbuild ranking remote and a Vite marketplace remote that share one auth instance ([ADR 0002](https://github.com/Gmendesfonseca/seleto-mfe/blob/dab28d20575db04412f77f21e1fc2505b845bf15/docs/adr/0002-vite-remote-shared-auth.md)). Sign in with a demo user below, then open "Vacancy ranking" as the company |
| [Marketplace screen](http://localhost:15173/marketplace) | The same UI, signed in as the company: post a gig, then as a candidate bid on it, then as the company accept, fund the escrow, wait for it to read `funded` and release it. The Ledger balances panel shows `escrow:<gig>` back at 0 and the candidate's payable account holding the bid. `e2e-demo/` drives this flow in a browser (see below) |
| [Mailpit](http://localhost:15025) | The one email the candidate got when the seed moved Ana Ribeiro's application to "interview", sent by the Elixir service (header `X-Seleto-Sender: elixir`) |
| [Jaeger](http://localhost:15686) | One trace across two services: `seleto-backend` (the `PUT` request and `outbox.relay publish`) and `seleto-notifications` (`sqs process candidate-notification` and `smtp send`) |
| [Ranking UI](http://localhost:15173), live status | Open the ranking and change an application's status (Swagger `PUT /applications/{id}` or `node scripts/demo-live-check.mjs`): the Status column updates in place and the indicator reads `live`, over a Phoenix Channels socket from the notifications service ([ADR 0006](docs/adr/0006-live-status-over-phoenix-channels.md)) |
| Marketplace, [port 15300](http://localhost:15300/health) | `scripts/demo-marketplace.sh` signs in as the seeded company and candidate, runs gig, bid, accept and fund with the tokens this API issued, and checks that the PSP's repeated webhooks leave exactly one funded escrow and that the API's refresh token gets `401`. The PSP is a fake: no real bank is involved ([seleto-marketplace](https://github.com/Gmendesfonseca/seleto-marketplace)) |
| Ledger, [port 15401](http://localhost:15401/invariants) | `scripts/demo-ledger.sh` funds and releases a gig, then checks that `escrow:<gig>` is 0 and the candidate's payable account holds the bid, that every entry sums to zero, that a replayed event changes nothing, that a second release gets `409`, and that killing the ledger mid-flight and restarting it converges on the same balances ([seleto-ledger](https://github.com/Gmendesfonseca/seleto-ledger)) |
| Payouts, disputes and refunds | `scripts/demo-payouts.sh` ends three gigs: the candidate collects a payout, the candidate concedes a dispute and the company is refunded, and the company concedes a dispute and releases. It checks who may take each step (the wrong party gets `403`) and that the ledger follows, with no entry posted twice |
| Chaos | `scripts/demo-chaos.sh` makes 12 status changes, kills the notifications container halfway, restarts it and checks that every outbox id got exactly one email in Mailpit (CI runs it after the smoke, marketplace, ledger and payout scripts) |
| [Threat model](docs/security/threat-model.md) | Threats with mitigations and open gaps |
| [Perf results](perf/results/recompute.md) | Before/after numbers for the batched match recompute, plus the [baseline](perf/results/baseline.md) |
| [ADRs](docs/adr) | Why: batch recompute, Terraform emulator, transactional outbox, notification strangler, Elixir owns notifications, live status over Phoenix Channels |

Sign in at the Ranking UI with one of two demo users, both with password `demo-only-not-a-secret`: the company `talent@acme.example.com` (ranking, post gigs, accept, fund, release, dispute) or the candidate `ana@candidates.example.com` (open gigs, bid, collect a payout, refund). The other candidates are `bruno@`, `carla@`, `diego@` and `elisa@candidates.example.com`. Open the UI as `http://localhost:15173`, not `127.0.0.1`: the API's CORS allows only that origin. All values are demo-only.

`e2e-demo/` is a Playwright suite for the running demo: the full gig-to-release flow, a wrong password, another company's gig refused, the ranking after sign-in, 375px and 1440px layouts, a refused funding while the payment provider is down and the funding timeout message. Run it with `cd e2e-demo && npm ci && npx playwright install chromium && npx playwright test`; CI runs it in the `demo` job and keeps the report and traces as an artifact on failure.

`scripts/demo-smoke.sh` curls the links above and fails on a non-2xx answer or a missing email or trace. Clean up with `docker compose -f compose.demo.yaml down -v`, which removes the containers and their data. Restarting Mailpit or Jaeger alone drops their in-memory data; `docker compose -f compose.demo.yaml run --rm seed` recreates it.

> 🇧🇷 **Resumo:** Seleto é o meu Trabalho de Graduação (TG, 2025): uma plataforma de recrutamento e seleção. Este repositório é o backend (NestJS). O frontend, feito com [Jonas Moura](https://github.com/jonasmouradev), está em [seleto-frontend](https://github.com/Gmendesfonseca/seleto-frontend). O projeto agora é a base de uma plataforma que evolui: cada migração (monólito → serviços, versões, bancos, nuvem) fica registrada abaixo, com ADR e métricas de antes e depois.

## What it does

- **Vacancies and hiring steps.** Recruiters define a vacancy, its requirements, benefits and responsible people, and build the process from reusable steps and vacancy templates.
- **Applications funnel.** Candidates apply; recruiters move them through the vacancy's steps.
- **Candidate–vacancy matching.** A weighted score ranks applicants: competences 40%, experience 25%, education 15%, location 10%, salary 10%. Competence requirements carry a priority (required, preferred or nice_to_have), a minimum number of years and a weight, and proficiency levels map to points.
- **Multi-company access control.** Users, companies, roles and permissions (RBAC), with JWT access tokens, refresh tokens and password reset.
- **Dashboard** with recruitment indicators.
- **i18n** in Portuguese and English.

## The problem

Recruiters usually screen applicants by hand: they open each profile and compare it against the vacancy's requirements one by one. Seleto lets the company state those requirements as weighted competences (priority, minimum years, weight) and ranks every applicant against them. The recruiter opens a sorted list instead of a pile of profiles.

## How it works

```mermaid
flowchart LR
    A["Company creates a vacancy"] --> B["Sets competence requirements: priority, minimum years, weight"]
    C["Candidate adds competences"] --> D["Candidate applies to the vacancy"]
    B --> E["Matching service computes a score per applicant"]
    D --> E
    E --> F["GET /vacancies/:id/best-candidates returns the ranking"]
```

Priority is one of `required`, `preferred` or `nice_to_have`.

![Demo: sign in, open a vacancy and see its applicants with match scores](docs/demo/seleto-demo.gif)

## API docs

- Swagger UI is served at `/docs` when the API is running (outside the `api/v1` prefix).
- `openapi.json` is committed at the repo root. CI runs `npm run openapi:check`, which regenerates it and `src/metadata.ts` and fails if either differs from what is committed.

## Sessions

Sign-in returns an access token (15 minutes) and a refresh token (7 days). Every `POST /auth/refresh` returns a new pair and retires the refresh token it was given; only its hash is stored. A retired token that comes back more than 10 seconds later revokes its whole session. Within those 10 seconds it is honoured, so two browser tabs refreshing at once both stay signed in; a thief replaying a token inside the window is not detected until the next replay.

Logout ends one session; a password reset, a confirmed change of email address and account deletion end all of the user's. None of them recalls an access token already issued: it stays valid until it expires, at most 15 minutes later.

Password reset keys last 1 hour, email secrets 24 hours; each works once and is stored hashed.

A new email address takes effect only once confirmed from that address. `POST /users/:id/email` (the account owner, with the current password) mails a link there and a notice to the old address; a newer request or a password reset cancels the older key. `PATCH /auth/confirm-email` needs only the key and answers 409 when another account has the address by then. Until it succeeds, sign-in uses the old address. It also ends every session and cancels the open password reset keys. The request never says whether an address is taken. A password reset does not cancel a pending change.

## Pagination

The application lists (`/applications`, `/vacancies/:id/applications`, `/applicants/:applicantId/applications`), the vacancy lists (`/vacancies`, `/vacancies/published`), `/steps` and `/addresses` answer `{ data, meta }` and take `page` and `limit`. The page size is 30 by default, which is also the maximum, so a client that does not page gets as many rows as one request can return; a larger value is rejected with 400. `meta.total` counts every match, not only the page. The ranking UI reads the first vacancy of the list and the demo scripts read the first page of a vacancy's applications, so the first page covers both.

## Architecture

A modular NestJS monolith. Each business area under `src/domain/` (vacancies, steps, applications, matching, competences, companies, users, auth, roles, permissions, …) owns its controller, service, DTOs and repositories behind interfaces, so persistence can be swapped without touching business rules.

| Concern | Choice |
|---|---|
| Runtime | Node.js, NestJS 11 (SWC builder) |
| Relational data | PostgreSQL 15 via Sequelize, versioned migrations in `migrations/` |
| Cache / queue | Redis 7, holds the shared rate limit counters; notifications go over SQS (see Async notifications) |
| Protection | Global rate limiting (Nest throttler guard), guard-based authorization, whitelisted request bodies |
| Ops | Health check module, Docker Compose for local stack |

## Async notifications

When a company moves an application to another status (the candidate's step in the process), the candidate gets an email. The change and the event are written in one database transaction (transactional outbox); a relay publishes the event to an SQS queue and the Elixir service [seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications) sends the email. That service is idempotent per outbox id, so retries and duplicate deliveries send one email. See [ADR 0003](docs/adr/0003-transactional-outbox.md) (the outbox; its consumer part is superseded) and [ADR 0005](docs/adr/0005-elixir-owns-notifications.md).

```mermaid
sequenceDiagram
    participant C as Company (HTTP)
    participant A as API
    participant DB as Postgres
    participant R as Outbox relay
    participant Q as SQS
    participant W as Elixir service
    participant M as SMTP (Mailpit)
    C->>A: PUT /applications/:id {status}
    A->>DB: BEGIN; UPDATE applications; INSERT outbox_events (+traceparent); COMMIT
    loop every second
        R->>DB: SELECT unpublished FOR UPDATE SKIP LOCKED
        R->>Q: send message (outbox id, traceparent)
        R->>DB: mark published_at
    end
    Q->>W: message
    W->>W: BEGIN; claim outbox_id in the Elixir service's own processed_events table
    W->>M: send email
    W->>W: COMMIT
```

The whole path (relay, SQS, the notifications service, Mailpit, Jaeger) runs in the reviewer demo above. Tracing is off unless `OTEL_TRACING_ENABLED=true`, and the relay can be turned off with `OUTBOX_RELAY_ENABLED=false`; see [docs/development.md](docs/development.md) for running the API on its own.

### Notification delivery

The relay sends each outbox row to SQS and marks it published only after SQS accepted it; if the send fails, the row is retried on the next poll, so the consumer deduplicates on the outbox id. The Elixir service is the only sender. See [ADR 0004](docs/adr/0004-strangle-notifications.md) for the migration and [ADR 0005](docs/adr/0005-elixir-owns-notifications.md) for where it ended.

| Variable | Default | Meaning |
|---|---|---|
| `OUTBOX_RELAY_ENABLED` | enabled | `false` turns the relay off. `SQS_QUEUE_URL` is required when it is `true` |
| `SQS_QUEUE_URL` | none | URL of the `seleto-candidate-notifications` queue |
| `SQS_REGION` | `us-east-1` | Region of the queue |
| `SQS_ENDPOINT` | unset | Endpoint override for an emulator; leave empty for AWS |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | none | Standard SDK credentials (dummy values for an emulator) |

The demo wires live status through `compose.demo.yaml`: the notifications service gets `JWT_SECRET` (the API's value, to verify the socket token) and `SOCKET_ALLOWED_ORIGINS` (comma-separated browser origins allowed to connect); the ranking UI gets `SELETO_NOTIFICATIONS_SOCKET_URL` (`ws://localhost:15400/socket`). Without that URL the UI opens no socket.

The message body is JSON (`outboxId`, `eventType`, `payload`, `traceparent`). Emails carry `X-Seleto-Outbox-Id` and `X-Seleto-Sender: elixir` headers.

One request is one trace across the queue and two services: HTTP request, database transaction, relay (`outbox.relay publish`) in `seleto-backend`, then `sqs process candidate-notification` and `smtp send` in `seleto-notifications`. The trace context is stored in the outbox row and the message body.

![A single Jaeger trace from the PUT request through the relay and the Elixir consumer to the SMTP send](docs/img/async-notifications-jaeger-trace.png)

## Known gaps

What the tenant checks cover and what they do not is spelled out here; the sections below are the current state, not a roadmap promise.

### Open items (tracked for the next milestone)

The full list, with severity and file references, is in the [threat model](docs/security/threat-model.md). The most important open items:

- **Access tokens outlive a logout** by up to 15 minutes: they are stateless, and other services verify them without asking this API (see [Sessions](#sessions)). Both token types still share one signing secret.
- **No password policy**, and signup still tells whether an email, username, CNPJ or CPF is taken (409).
- Nothing in the API issues an account activation secret yet; `POST /users` checks one.
- **Roles and permissions** are not wired: the `/roles` handlers read no input and nothing enforces a permission. Access is decided by ownership only.
- `GET /competences` is not paginated, and a concurrent duplicate competence name returns 500 instead of 409.
- Match scores are not recomputed when a candidate's competences change, and the recompute on requirement change runs synchronously.
- The OpenAPI document marks `minScore` on best-candidates as required, but it is optional.

### v1 baseline

This is the honest v1 baseline the evolution log starts from:

- No OpenAPI/Swagger contract (added in the 2026-11 OpenAPI milestone, see the log).
- The e2e specs, the IDOR suite included, run over stubbed repositories. `npm run test:db` runs the session, signup and schema paths against Postgres, but CI does not run it.
- Both token types share one signing secret (a separate refresh secret would be stronger).

## Evolution log

| Date | Change | Why | Before → after |
|---|---|---|---|
| 2025 | v1: modular monolith delivered as graduation project | — | baseline |
| 2026-11 | Green baseline: typecheck, lint, unit and e2e fixed; CI workflow added | SWC builds skipped type checking, so errors piled up unseen | type errors, failing unit suites and failing e2e suites → all green (per-run counts are in the [CI job summary](https://github.com/Gmendesfonseca/seleto-backend/actions/workflows/ci.yml)) |
| 2026-11 | OpenAPI contract, global competences, person-competence endpoint, vacancy applications/stats endpoints, demo seed | Matching needed real competence data and a documented, CI-checked API to be demonstrable | no contract → `openapi.json` checked in CI by `openapi:check`; `npm run demo:seed` builds a ranked demo vacancy |
| 2026-11 | Performance harness (1M applications, k6) and batched match recompute on requirement change | The ranking read was already fast (one indexed query, p95 ~3–5 ms); the real gap was stale scores after requirements changed. See `perf/` and ADR 0001 | Recompute for 10,000 applicants: naive 31.4 s / 40,010 SQL statements → batched 4.0 s / 61 (median of 3) |
| 2026-11 | Multi-tenant security: tenant scoping, IDOR suite, per-user rate limit, threat model, SECURITY.md | Any authenticated user could read or change another company's vacancies, spoof the company through a header, apply as someone else or delete another person's competences | IDOR e2e suite (company A vs B, person X vs Y); 40 threats modeled, with status per threat in the [threat model](docs/security/threat-model.md); passwords no longer logged; rate limit 60/min per IP for everyone → 300/min per user, 5/min per IP on auth routes |
| 2026-11 | Async notifications (superseded by M10, the strangler end below): transactional outbox, BullMQ relay and idempotent email consumer, OpenTelemetry trace across the queue | A status change could not notify the candidate without risking a lost or phantom email (publish-after-commit has a dual-write gap). See ADR 0003 | no notifications → email to the candidate on every status change, written in the same transaction as the change; a failed send is retried and a duplicate delivery sends one email; one Jaeger trace from HTTP to SMTP |
| 2026-11 | Terraform for the whole stack (VPC, ALB, ECS Fargate, RDS, ElastiCache, SQS, ECR), applied against a local AWS emulator, with `terraform test` and a cost estimate. See `infra/` and ADR 0002 | The infrastructure only existed in prose, and the project allows no real cloud spend or credentials | no infra code → 1 module + 1 local env; 17 plan-time tests with a mock provider; full apply and destroy on Floci; real-deployment estimate about $102/month |
| 2026-11 | Reviewer demo: one `docker compose -f compose.demo.yaml up -d --build` runs the API, ranking UI, Mailpit and Jaeger, seeded, with a smoke script | A reviewer should see the ranking, the email and the cross-queue trace without wiring four repos and services by hand | manual setup of 5 services and 2 repos → 1 command, with URL checks in `scripts/demo-smoke.sh` |
| 2026-12 | Notifications strangler, step 1 (superseded by M10, the strangler end below): the relay also publishes to SQS behind `NOTIFICATIONS_OWNER`, consumed by the Elixir service [seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications). See ADR 0004 | Notifications move out of the monolith without a big-bang cutover: both senders run side by side until their emails are proven identical | one sender (Nest/BullMQ) → two senders in the demo (`NOTIFICATIONS_OWNER=both`); `demo-smoke.sh` asserts both emailed the same outbox event with identical subject, recipient, text and HTML |
| 2026-12 | Notifications strangler, end (M10): the relay sends to SQS only; the BullMQ consumer, queue and the backend `processed_events` table are deleted, and the trace now crosses SQS into the Elixir service. See ADR 0005 | The parity window proved the Elixir emails identical; keeping a second sender and a second dedup table only added code to maintain | two senders → one (Elixir); `NOTIFICATIONS_OWNER` and 3 BullMQ packages removed; `demo-smoke.sh` asserts one email from `elixir` and one Jaeger trace spanning both services |
| 2026-12 | Live application status: the Elixir service pushes `application_status_changed` over Phoenix Channels (JWT auth, company topic, broadcast after commit), the ranking shows a Status column that updates in place, and `step_changed` carries `companyId` and `personId`. See ADR 0006 | Recruiters had to reload to see a step move; the service already saw every change | status visible after reload → pushed in place; `demo-smoke.sh` checks the broadcast and a refused foreign join, `demo-chaos.sh` kills the notifications container mid-flight and checks one email per outbox id |
| 2026-12 | Access and refresh tokens are no longer interchangeable: `typ` claim set at signing, the auth guard accepts only `access`, `/auth/refresh` accepts only `refresh` | A stolen refresh token granted 7 days of API access, and an access token could be sent to `/auth/refresh` to mint new sessions | Refresh token on a protected route: 200 → 401; access token at `/auth/refresh`: 200 → 401; tokens without `typ` are rejected, so sessions issued before this change must sign in again |
| 2026-12 | Revocable sessions and closed input gaps: hashed, rotating refresh tokens; expiring single-use secrets; request whitelist; public `/health`; Redis-backed rate limit | Logout did nothing, a reset left every token valid, and undeclared body fields reached the models | refresh token reusable for 7 days → single use, revocable; access token 1 day → 15 minutes; sessions issued before this change must sign in again |

Archive: pre-2026 planning documents are kept in [`docs/archive`](docs/archive) for history only.

## Credits

Backend by Gabriel Mendes Fonseca, with contributions from Jonas Moura. Frontend by Jonas Moura and Gabriel Mendes Fonseca.

## License

[MIT](LICENSE).
