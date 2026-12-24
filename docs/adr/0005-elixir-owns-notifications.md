# 0005. Elixir owns notifications

Status: accepted (2026-12-01); completes [ADR 0004](0004-strangle-notifications.md)

## Context

ADR 0004 ran two senders side by side behind `NOTIFICATIONS_OWNER`: the BullMQ consumer in this API and the Elixir service `seleto-notifications`, fed by the same outbox relay through SQS. The demo's parity check showed both produced identical emails (same subject, recipient, text and HTML) for the same outbox id. Keeping both only doubles the code to maintain, and the BullMQ path cannot join a trace that continues in the Elixir service.

## Decision

- The relay sends every outbox row to SQS and nothing else. It still writes the `traceparent` of its `outbox.relay publish` PRODUCER span into the message, and still marks a row published only after SQS accepted it.
- `NOTIFICATIONS_OWNER` is removed. `SQS_QUEUE_URL` is required while `OUTBOX_RELAY_ENABLED` is `true`.
- The BullMQ processor, the queue registration, the queue module and the BullMQ packages are deleted.
- The backend's `processed_events` table is dropped by a reversible migration; its down recreates the table exactly as migration `20240101000036` created it. The Elixir service keeps its own `processed_events` in its own database.
- The Elixir service is the only sender (`X-Seleto-Sender: elixir`) and continues the trace: its `sqs process candidate-notification` span descends from `outbox.relay publish`, so one Jaeger trace spans `seleto-backend` and `seleto-notifications`.
- Redis stays: the health check pings it. The rate limiter uses in-memory counters.

## Consequences

- One sender and one dedup table; no ownership flag to keep consistent across deployments.
- Delivery is still at least once. During an SQS outage rows stay unpublished and are retried with the backoff below.
- Rollback is `git revert` of this change: it restores the processor, the queue, the flag and the BullMQ packages, and the migration's down recreates `processed_events`. The table's rows are not restored; the restored Nest consumer would treat old outbox ids as unseen, so roll back only for events that are not already in SQS.
- Without the Elixir service running, emails stop; the backend no longer has a fallback sender.

## Failing rows

A row SQS rejects (an oversized message, for example) used to roll back the whole batch and stay at the head of the queue, stopping every later notification. Each row is now published and marked on its own inside the batch transaction:

- A failure increments `attempts`, stores `last_error` and sets `next_attempt_at` to 2s, 4s, 8s and so on, capped at 60s. The other rows of the batch are published and marked as usual.
- Rows that were never attempted are read before retries, so failing rows cannot fill a batch ahead of new ones.
- No row is ever parked or dropped: an SQS outage looks like every row failing, and giving up after some number of attempts would lose notifications. A row that can never be sent is retried once a minute and shows up as a growing `attempts` with its `last_error`; removing it is a manual decision.
- A database error while marking a row still rolls back the batch, which is then sent again. The consumer deduplicates on the outbox id.
- Retried rows are delivered after later ones, so order is only approximate.

## Not done

- No dead-letter queue configuration; it belongs to the queue's provisioning.
