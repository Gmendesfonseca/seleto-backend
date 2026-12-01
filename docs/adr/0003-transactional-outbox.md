# 0003. Transactional outbox for candidate notifications

Status: Superseded by [ADR 0005](0005-elixir-owns-notifications.md) (consumer moved to seleto-notifications over SQS). The outbox write and relay still stand; the BullMQ consumer and the backend `processed_events` table described below were removed. Kept as history.

## Context

A candidate should get an email when their application moves to another step. The pipeline is stored as `applications.status`; there is no separate current-step column, so a change of `status` is the step move. Sending the email or publishing a message directly from the request has a dual-write problem: the database and the broker cannot commit together.

## Decision

- `ApplicationService.update` writes an `outbox_events` row in the same Sequelize transaction as the status update, only when the status actually changes and the candidate has an email. If either write fails, both roll back.
- The payload is a snapshot (candidate email and name, vacancy title, previous and new status), so the consumer needs no lookups.
- A relay polls unpublished rows every second (`OUTBOX_POLL_INTERVAL_MS`), in batches of 50, with `SELECT ... FOR UPDATE SKIP LOCKED`, adds each to a BullMQ queue with `jobId = outbox id` and sets `published_at`, all in one transaction. Several API instances can run the relay without taking the same rows.
- The consumer sends the email through the existing `MailerService` (Mailpit locally: `SMTP_SECURE=false`, empty credentials; the mailer module now omits `auth` when no username is set and the SMTP variables have localhost defaults).
- Idempotency: the consumer inserts `processed_events (outbox_id, consumer)` (primary key) and sends the email in the same transaction. A duplicate delivery finds the committed row and does nothing; a failed send rolls the marker back so the retry sends again. BullMQ retries 3 times with exponential backoff (queue module defaults).
- OpenTelemetry (OTLP over HTTP to Jaeger) is opt-in with `OTEL_TRACING_ENABLED=true`; otherwise the API calls are no-ops. The `traceparent` of the request is stored in the outbox row and copied to the job, and the relay and consumer spans are children of it, so one request is one trace.

## Alternatives

- Publish after commit: simple, but a crash between commit and publish loses the notification, and publishing before commit can send an email for a change that rolled back.
- Publish inside the transaction: the same dual-write gap in the other direction.
- Change data capture (Debezium or logical replication): no polling and lower latency, but a large operational cost for one event type.
- Send the email in the request: couples request latency and success to SMTP.

## Consequences

- Delivery is at least once, made effectively once by the consumer marker. One window remains: if the SMTP send succeeds and the marker commit then fails, the retry sends a second email.
- The email is sent while the marker transaction holds a database connection, so a slow SMTP server ties up a pool connection per in-flight job.
- Polling adds up to about a second of latency and a constant light query load; the partial index on unpublished rows keeps it cheap.
- Events are delivered roughly in order but not strictly: a retried job can arrive after a later event for the same application.
- Pg spans are only recorded under an existing parent span (`requireParentSpan`), so the relay's polling queries do not create a trace per poll.

## Not done

- No cleanup of published `outbox_events` and `processed_events` rows (they grow without bound); a retention job is needed.
- No dead-letter handling or alerting for jobs that fail all 3 attempts; they stay in the BullMQ failed set (last 1,000 kept).
- No notification for events other than step changes, no per-candidate preferences or unsubscribe, no localized or templated email body (plain text and minimal HTML).
- The existing React email templates and the mailer's template directory are not used here; the mailer module's template path does not resolve in the built app, which predates this work.
- No end-to-end automated test across Postgres, Redis and SMTP; that path was verified manually (see the Jaeger screenshot in the README).
