# ADR 002: Neon Postgres and one small server

**Status:** accepted, 2026-11-29; Render with Render Postgres is a second way to deploy, ADR 017

**Context:** one Postgres holds jobs, users, the queue and agent checkpoints. An API and a worker need somewhere to run, on a small budget.

**Decision:** Neon managed Postgres in Frankfurt; the API and worker on one Hetzner server in Germany, next to it.

**Consequences:**

- Managed backups and branches without running Postgres ourselves.
- Database and server are a few milliseconds apart.
- Neon bills the time the database is awake, and queue polling keeps it awake. Prices checked 2026-11-30: $0.106 per compute-hour and $0.35 per GB-month. Awake all month at 0.25 CU that is about $19, or $39 at 0.5 CU. With the server, about $25-45 a month.
- Direct connections with small pools; the pooled endpoint is not needed at this size.
