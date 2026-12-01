# 0004. Strangle notifications into a separate service over SQS

Status: accepted (2026-11-30); completed by [ADR 0005](0005-elixir-owns-notifications.md). `NOTIFICATIONS_OWNER` and the BullMQ path described below no longer exist; kept as history

## Context

Candidate emails are sent by a BullMQ consumer inside this API (ADR 0003). Notifications are moving to an Elixir service that owns its own database and sends the same emails. The two senders have to coexist while the new one is proven, and the switch has to be reversible without a deploy of both sides.

## Decision

- The outbox relay stays the only producer. It sends each row to SQS (standard queue) as a JSON message identical to the BullMQ job data: `outboxId`, `eventType`, `payload`, `traceparent`.
- An ownership flag, `NOTIFICATIONS_OWNER`, selects the targets: `nest` (BullMQ only, the default), `both` (BullMQ and SQS) or `elixir` (SQS only). It is validated at startup; `SQS_QUEUE_URL` is required for `both` and `elixir`.
- A row is marked published only after every target for the current mode accepted it. If one target throws, the transaction rolls back and the row is retried on the next poll.
- Parity window: in `both`, each event produces two emails, one per sender. Every email carries `X-Seleto-Outbox-Id` and `X-Seleto-Sender` (`nest` or `elixir`), so the pair can be compared on subject, recipient and bodies. When they match, the flag moves to `elixir`; the BullMQ consumer is removed in a later change.
- Each consumer deduplicates on `(outbox id, consumer)` in its own database; the services share no tables.

## Alternatives

- Call the Elixir service over HTTP from the relay: couples the relay to the availability of the new service and needs retry logic that a queue already provides.
- Switch with a big bang: no way to compare the two senders on real events and no cheap rollback.
- Percentage or per-company routing: finer control, but more state and no extra proof for a single event type.

## Consequences

- Delivery stays at least once. In `both`, a failure of one target re-sends to the other on retry, so duplicates are expected and tolerated by the consumers.
- A SQS outage blocks publishing in `both` and `elixir`, and in `both` it also delays BullMQ delivery, because the row is retried as a whole. This is accepted for a short parity window.
- Rollback is a configuration change: set the flag back to `nest`.
- Rows relayed while the flag was `elixir` and still unconsumed in SQS are not recalled by switching back; the new service finishes them.
- Message ordering is not guaranteed on a standard queue, as with BullMQ retries.
- The relay holds one SQS client for the process; credentials come from the standard AWS environment variables.

## Not done

- No dead-letter queue configuration; it belongs to the queue's provisioning.
- No removal of the BullMQ consumer yet (done in ADR 0005).
