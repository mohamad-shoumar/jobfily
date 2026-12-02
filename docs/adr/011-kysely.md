# ADR 011: Database access is Kysely with plain SQL migrations

**Status:** accepted, 2026-12-01

**Context:** NestJS needs a way to query Postgres and change its schema. The schema leans on things ORMs handle badly: partial indexes on open jobs, `skill_bits` as `bit(320)`, `CHECK` lists for status, stage, level, role and verdict, and GIN indexes on arrays (`docs/data-model.md`).

**Options:** Prisma; TypeORM; Drizzle; Kysely (a typed SQL builder) with migrations written in plain SQL.

**Decision:** Kysely for queries, typed from `database/schema.ts`. Migrations are plain SQL files, `NNNN_name.up.sql` with a matching `NNNN_name.down.sql`, each run in a transaction.

**Consequences:**

- Prisma and TypeORM can't express partial indexes cleanly, and Drizzle has no bit type.
- With plain SQL, the migration says exactly what Postgres gets, and Kysely still type-checks every query against the schema.
- No generated migrations: `schema.ts` and the SQL are kept in step by hand, in the same commit, and every up has a tested down.

**Revisit when:** the hand-kept types drift from the database often enough to cause bugs. Then generate `schema.ts` from the live schema.
