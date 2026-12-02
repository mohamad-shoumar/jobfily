# ADR 003: The job queue is pg-boss, in our own Postgres

**Status:** accepted, 2026-11-29

**Context:** the API hands slow work to the worker ("prepare job X", "fetch all boards at 02:00"). That work must survive crashes and be retried.

**Options:** run it inside the API with no queue; a Postgres-backed queue (pg-boss, Graphile Worker); Redis (BullMQ); a cloud queue (SQS, Inngest); a message broker (RabbitMQ, Kafka).

**Decision:** pg-boss.

**Consequences:**

- About 10k queue jobs a day is a tiny load for Postgres.
- No extra service to run, pay for or back up.
- A data change and the job it queues commit together or not at all.
- Agent checkpoints sit in the same database.

**Revisit when:** queue load shows up in database metrics, or per-queue rate limits become painful. Moving to BullMQ would be a library swap behind the `JobQueue` port, not a rebuild.
