# Data model

## Tables

**Catalog (shared by all users)**

| Table     | One row per                                           | Main columns                                                                                                                                                         | Indexes                                                             |
| --------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| companies | employer                                              | name, domain                                                                                                                                                         | name                                                                |
| boards    | company page on one job site                          | company, ats, slug, region, state (candidate/active/dead), last_fetched_at                                                                                           | (ats, slug) unique                                                  |
| postings  | posting seen on a board, **developer or not**         | board, external id, url, content_hash, verdict (+ reason), job (null if not a developer job), first_seen, closed_at                                                  | (board, external id) unique; content_hash                           |
| jobs      | opening (two boards' postings of one opening = 1 job) | company, title, role, level, years_min, arrangement, countries[], skill_bits `bit(320)`, skills[], excerpt, description, posted_at, status, evidence, tagger_version | partial on open: (role, level), countries (GIN), posted_at; company |
| skills    | skill                                                 | name, aliases, bit (fixed), retired_at                                                                                                                               | name, bit                                                           |

`postings` keeps non-developer postings as a small row with no description, so the daily fetch skips the ~270k it has already judged and only re-reads one whose `content_hash` changed.

**Per user, and Prepare (planned)**

| Table                                    | Main columns                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| users, sessions; mcp_clients, mcp_tokens | sign-in; OAuth for the MCP server                                            |
| filters                                  | roles[], levels[], countries[], arrangement, visa, max_years, skill_bits     |
| profiles                                 | the user's facts and CV bullets                                              |
| answer_bank                              | question, answer, profile facts used                                         |
| user_jobs                                | seen / saved / not for me + reason                                           |
| applications                             | stage, how Applied was confirmed, dates                                      |
| form_questions                           | per posting: the application form's questions (json), fetched_at             |
| prepared_applications, prepared_answers  | one per job prepared; per answer: field, kind, answer, source, what it cites |

**Machinery:** pg-boss's own tables (schema `pgboss`) and, later, LangGraph's checkpoint tables for the built-in quota (ADR 010).

## Design rules

Code and tests cite these as "data rule N".

1. **Account deletion reaches every copy.** Every per-user table has `user_id references users on delete cascade`. Agent checkpoints are deleted by our code when a run is ready, and on account deletion. pg-boss keeps finished jobs for 1 day. A "where user data lives" list is kept, and deletion is tested against it.
2. **One job per opening.** `jobs.dedup_key` = company + cleaned title + place; `postings.job_id` points to it. Too loose merges London and Berlin; too strict shows one job twice. Measured by eval 5 (`docs/evals.md`).
3. **Write only what changed.** No daily `last_seen` on postings: `boards.last_fetched_at` records the fetch, a posting missing from a successful fetch gets `closed_at`, and a posting is rewritten only when its `content_hash` changes.
4. **Skill positions are fixed forever.** `skills.bit` never changes. A new skill takes the next free position; a removed skill is retired and its position never reused. The database refuses to delete or truncate skills.
5. **The database refuses bad data.** Primary keys everywhere; unique keys on natural identities; `CHECK` lists for `status`, `stage`, `level`, `role` and `verdict`; `NOT NULL` where a value is required; `timestamptz` for every time.
6. **Per-user indexes lead with `user_id`.**
7. **No user sees another's data.** Every per-user query goes through a repository method that requires a `userId`; a test signs in as user B and asks for user A's data. Postgres row-level security is the upgrade if this layer is ever bypassed.
8. **The API refuses a shortlist with no filters.** No role gives a 400; no date adds "last 30 days".
9. **"Why us" reads only the company's open postings.**
10. **A restore is rehearsed before launch:** a point-in-time restore to a branch, with row counts compared.

## Retention

- **Closed jobs:** the description and excerpt are deleted; the row keeps company, title, link, tags and dates, so trackers and old prepared answers still point to it.
- **Agent checkpoints** (they hold CV text): deleted as soon as the run is ready.
- **Account deletion:** removes every row of the user. The database's restore window is kept at 1 day.

## Size and speed

Measured with a real fetch of 56,331 developer jobs (2026-11-28).

| What                                       | Size              |
| ------------------------------------------ | ----------------- |
| 56k jobs with descriptions, plus indexes   | ~250-290 MB       |
| `postings` rows for all 325k postings seen | ~50 MB (estimate) |
| New developer jobs a day                   | ~500, ~2 MB       |

Skills are stored as a bit string, so "how many of your skills does this job name" is one AND plus a bit count. The title-word weights are sent with the query, not looked up per row. Against scoring skills row by row, this gave the same results on all 56k rows and was 34 times faster on the worst query (327 ms → 10 ms locally).

On Neon at 0.25 CU (Frankfurt, median of 5 runs, database time):

| Query                              | One user | 8 users at once (each) |
| ---------------------------------- | -------- | ---------------------- |
| Typical filters (~400 jobs scored) | 11 ms    | 123 ms                 |
| Role + level, any place (~8,500)   | 28 ms    | —                      |
| No filters, last 30 days (~14,700) | —        | 297 ms                 |
| No filters at all (56k)            | 90 ms    | 660 ms                 |

That last row is why rule 8 exists: the worst real case is about 15k jobs scored, not 56k.
