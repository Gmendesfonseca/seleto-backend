# 0006. Live status over Phoenix Channels

Status: accepted (2026-12-01); builds on [ADR 0005](0005-elixir-owns-notifications.md)

## Context

A recruiter moving a candidate's application to another step saw the change only after reloading the ranking screen. The Elixir notifications service already receives every `application.step_changed` event from SQS, so it knows the moment a status changes.

## Decision

- The push channel lives in the Elixir service as a Phoenix Channels socket (`/socket`, v2 JSON serializer), not in the Nest API. Phoenix's PubSub fans out to many sockets and survives process crashes under supervision; adding a WebSocket gateway to the monolith would couple it to a second runtime concern it does not otherwise have.
- Authentication reuses the backend's JWT. The socket verifies the HS256 token with the same `JWT_SECRET` and rejects expired, unsigned, wrongly signed and malformed tokens. No second credential exists.
- Authorisation is the topic: `company:<companyId>`. A socket may join only the topic equal to the `companyId` claim of its token; any other join is answered `forbidden`. Candidate tokens carry no company and join nothing. Origins come from `SOCKET_ALLOWED_ORIGINS`.
- The backend writes `companyId` and `personId` into the `step_changed` payload, in the same transaction as the status change. Rows written before this change lack them: they still produce an email and no broadcast.
- The service broadcasts `application_status_changed` only after the message is processed for the first time: marker inserted, email sent, transaction committed. A duplicate delivery does not broadcast again, and a broadcast failure never fails or retries the SQS message, so live status is best effort on top of the at-least-once email.
- The ranking response gains `applicationStatus` (read with one extra query per page, scoped by the vacancy the caller already owns), so the first paint and the live updates show the same field.

## Consequences

- The Elixir service now holds the backend's signing secret; rotating it means rotating both.
- Delivery to the browser is not guaranteed. A client that misses an event shows the old status until the next load, which is why the ranking still reads the status from the API.
- The company topic leaks nothing a company cannot already read from `best-candidates`: ids and statuses of its own applications.

## Resilience evidence

- ExUnit in the notifications repo kills the Broadway producer, a processor and the channel and PubSub processes and checks that supervisors recover them, and that a message in flight during a processor kill is emailed exactly once.
- `scripts/demo-chaos.sh` triggers 12 status changes through the API, `docker kill`s the notifications container halfway, starts it again and asserts that every outbox id has exactly one email in Mailpit. It is shown failing first when it expects one email too many and when a duplicate is injected.

## Not done

- No presence, no candidate-facing channel and no replay of missed events.
