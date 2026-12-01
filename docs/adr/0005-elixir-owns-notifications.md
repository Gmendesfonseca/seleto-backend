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
- Delivery is still at least once. An SQS outage blocks publishing, and rows are retried on the next poll.
- Rollback is `git revert` of this change: it restores the processor, the queue, the flag and the BullMQ packages, and the migration's down recreates `processed_events`. The table's rows are not restored; the restored Nest consumer would treat old outbox ids as unseen, so roll back only for events that are not already in SQS.
- Without the Elixir service running, emails stop; the backend no longer has a fallback sender.

## Not done

- No dead-letter queue configuration; it belongs to the queue's provisioning.
