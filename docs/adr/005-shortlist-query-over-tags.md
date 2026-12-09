# ADR 005: The shortlist is a query over checked tags

**Status:** accepted, 2026-11-29; updated 2026-12-03 (tags come from AI with checked quotes, ADR 012); updated 2026-12-03 (the query as built: filters, the listing date, ranking, paging); updated 2026-12-03 (signed-in users: saved filters, "not for me", the public route); updated 2026-12-06 (title words weighed at 12:00 UTC, after the daily fetch); updated 2026-12-08 ("not for me" takes no reason or note); updated 2026-12-09 (the web app shows fewer of the reasons)

**Context:** decide which of about 56k open jobs fit a user, fast, with a reason they can read. Open-source job tools either don't measure matching against labelled data, or score every job per user with an LLM and give no reason that can be checked.

**Decision:**

- Each job is tagged once when it is stored (role, level, years, place, arrangement, skills), each tag with the words that decided it (ADR 012: AI with code-checked quotes, code rules as the first pass and fallback).
- Missing information never drops a job; only evidence against it does.
- The shortlist is one SQL query over those tags: role and level decide what is in; skills named in the posting and title words (rarer words count more) decide the order.
- Nothing is stored per user per job; the list is computed when the user opens it.
- Ranking against a user's whole profile, and "why this job fits me", is done by the user's own assistant over MCP, on top of this list (ADR 012).

**Rejected:** embeddings for the shortlist. They cost more storage, give no reason to show, and were not more reliable than tags.

**Measured by:** evals 1-4 (`docs/evals.md`).

## The query as built (2026-12-03)

**Filters** (`packages/shared` `ShortlistQuery`, `GET /shortlist`): roles (required), levels, countries, remote, arrangements, your skills, and "listed within N days" (1-365). No role is a 400 before anything is read; no date reads the last 30 days (data rule 8). A skill the registry does not know, or has retired, is a 400 naming it.

**What is in.** Each filter judges a job by one tag, and only a stated tag that contradicts the filter drops it (`domain/judge.ts`, `fits`; the SQL in `infrastructure/kysely-shortlist.ts` applies the same rule, and an integration test compares the two on real tune postings):

| Filter      | In                                                                       | Out                                          | Not stated (stays)          |
| ----------- | ------------------------------------------------------------------------ | -------------------------------------------- | --------------------------- |
| role        | the job's role is one of yours                                           | any other role                               | never: every job has a role |
| level       | its level is one of yours; with no level, its required years' bracket is | another level, or years in another bracket   | no level and no years       |
| countries   | it names one of your countries, or is open to anywhere (`*`)             | it names only other countries, remote or not | no place                    |
| remote only | (no countries given) its arrangement is remote                           | on-site or hybrid                            | no arrangement              |
| arrangement | its arrangement is one of yours                                          | another arrangement                          | no arrangement              |

The level brackets are the tagger's (`levelOfYears`: 0-1 entry, 2-4 mid, 5-7 senior, 8+ staff+). With countries given, `remote` adds nothing: a remote job still has to be open to one of them, because one limited to other countries is evidence against.

**The date: the opening's newest listing.** A job's `posted_at` is the earliest date across its postings, so an opening first posted in 2021 is 2021 however often it is listed again. Three dates could serve "listed within N days":

- `jobs.posted_at` (earliest): hides an opening the company listed again last week because it is still hiring.
- the day the catalog first saw the job (`jobs.created_at`): a re-post joins the job it already has, so this date never moves either; and on a newly filled catalog every job looks new for its first 30 days, which also undoes rule 8's bound on how many jobs a request scores.
- the newest listing: each open posting's date as its board gives it (`postings.posted_at`, added by migration 0008 and written by every fetch), or the day the catalog first saw it when the board gives none; the job's date is the newest of its open postings'.

The shortlist uses the newest listing. It is the only one of the three that shows the 2021 opening listed again last week, which is a still-open job a user wants; a closed re-post does not count, and an undated posting is never dropped for having no date. An opening never listed again since 2021 is outside every window (at most 365 days): such long-standing ads are left to a later "no date limit" choice, which rule 8 does not allow today. Migration 0008 copies the job's date onto a posting saved before it when that posting is its job's only one; postings sharing a job count from `first_seen` until their board changes them. The response carries both dates: `listedAt` (what the filter read) and `postedAt` (the earliest).

**Order.** Your skills the posting names (one AND and a bit count on `skill_bits`, data rule 4), then the summed weights of your title words its title holds, then the newest listing, then the newest id. Your title words are each chosen role's words (`ROLE_TITLE_WORDS`: "backend", "server"; "devops", "platform", "sre", ...) and the words of your skills' names; their weights are `ln(open jobs / open jobs whose title has the word)` from `title_word_weights`, refreshed by the worker daily at 12:00 UTC (10 hours after the 02:00 fetch starts) and by `pnpm title-weights`, and sent with the query. `jobs.title_words` is computed by the database from the title (migration 0008), the same way `titleWords()` computes it, so no code path can leave it empty.

**Paging.** Keyset, no OFFSET: the cursor holds the last row's four sort keys (the title score in thousandths and the date in microseconds, both integers, so the comparison is exact), and the next page is one row comparison. Every row comes once however the pages are cut.

**Each row's reasons.** For each filter met, the tag that met it and the posting's words behind it (`jobs.evidence`), the listing date, your skills the posting names with their words, and which of level, years, place and arrangement are not stated. The link is the lead posting's (data rule 2's lead order). The api and the MCP tools still return all of this. The web app shows less (amended 2026-12-09): a row shows the company, place, level, listing day and your skills, without a line per reason, since the role and arrangement repeat what you searched for; the drawer shows the job's facts and the posting with the words behind its tags marked, and no "not stated" line.

**Users** (migration 0009, data rules 5-7).

- **Saved filters.** One set per user (`saved_filters`), the same filters as the query (`packages/shared` `SavedFilters`), kept by `PUT /me/filters` and read by `GET /me/filters`, which answers 404 until something is saved. The web app reads that 404 as "ask first": after the first sign-in it shows a short form (roles, levels, countries and remote, arrangement, skills), saves it and lands on the shortlist; a user with saved filters goes straight to the shortlist.
- **`GET /me/shortlist`** reads the saved filters. A filter the query names (the same parameters as `GET /shortlist`) replaces the saved one for that request only and is never saved. With nothing saved and no role named, it is refused like any request with no role (rule 8). A saved skill the registry has since retired is left out and named (`retiredSkills`), so the list still loads.
- **"Not for me."** `POST /me/jobs/:id/hide` (no fields: the web app sends `{}`) and `DELETE /me/jobs/:id/hide` to undo; `GET /me/jobs/hidden` lists them, each with when it was hidden. Hiding takes no reason and no note (amended 2026-12-08): it is one action, and migration 0013 dropped the stored reasons and notes. A field an older client still sends is ignored, and hiding a job already hidden keeps when it was first hidden. The MCP tool `hide_job` likewise takes only the job id. A hidden job never comes back on that user's shortlist. In the web app it leaves the list at once, with no undo banner; the account page links to the list of jobs you hid, where it can be shown again. The use case reads the user's hidden job ids through `userScoped` and passes them as `excludeJobIds`. With 500 hidden jobs this measured the same as none hidden, and the same as an anti-join on `hidden_jobs` inside the SQL (docs/data-model.md). The anti-join was not chosen: the shortlist SQL is a raw query, which `userScoped` cannot check, so it would be a second exception to rule 7.
- **The public route stays.** `GET /shortlist` is a public search of the shared catalog, which holds no user data. It never reads a session, so it can never apply anyone's saved filters or hidden jobs, even when a signed-in browser sends its cookie; a test checks this. Signed out, the web app's Shortlist page uses it.
- **One user's data stays theirs** (eval 13). The user is always the session's, never an id from the path, query or body. Undoing a job another user hid is 404, the same as for a job never hidden, and their row stays. Account deletion removes both tables' rows (on delete cascade), and the deletion test requires a row in every per-user table before it deletes.

**Speed.** Measured locally (`pnpm seed-catalog`, then `pnpm bench-shortlist`) on a made-up catalog shaped like the real one: 56,000 open jobs, 10,000 closed, 342,515 postings, about 15,200 jobs listed in the last 30 days. One user, p50 / p95: typical filters 12 / 13 ms; role and level, any place 19 / 20 ms; every role, 30 days 44 / 46 ms; one role over a year 21 / 22 ms. 8 users at once: 48 / 113 ms; 20 users: 104 / 311 ms. Eval 14's target (p95 < 500 ms) is on Neon at 0.25 CU and is not measured yet. `EXPLAIN (ANALYZE, BUFFERS)` showed the existing indexes serve the query: it reads the listings in the window through `postings_job_id_idx`, and a partial index on the listing date made no request faster, so migration 0008 adds none.
