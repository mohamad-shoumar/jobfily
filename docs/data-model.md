# Data model

## Tables

**Catalog (shared by all users)**

| Table               | One row per                                                                                      | Main columns                                                                                                                                                                                                                 | Indexes                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| companies           | employer                                                                                         | name, domain                                                                                                                                                                                                                 | name                                                                                                                    |
| boards              | company page on one job site                                                                     | company, ats, slug, region, state (candidate/active/dead), last_fetched_at                                                                                                                                                   | (ats, slug) unique                                                                                                      |
| postings            | posting seen on a board, **developer or not**                                                    | board, external id, url, content_hash, verdict (+ reason), job (null if not a developer job), posted_at (the board's date), first_seen, closed_at; print: dedup_key, text_sketch[], requisitions[], places[], named_places[] | (board, external id) unique; content_hash; partial on open with a job: company + title of dedup_key, requisitions (GIN) |
| jobs                | opening (two boards' postings of one opening = 1 job)                                            | company, title, title_words[] (computed from the title), role, level, years_min, arrangement, countries[], skill_bits `bit(320)`, skills[], excerpt, description, posted_at, status, evidence, tagger_version                | partial on open: (role, level), countries (GIN), posted_at; company                                                     |
| skills              | skill                                                                                            | name, aliases, bit (fixed), retired_at                                                                                                                                                                                       | name, bit                                                                                                               |
| title_word_weights  | word of an open job's title                                                                      | weight = ln(open jobs / open jobs whose title has it), updated_at                                                                                                                                                            | word (primary key)                                                                                                      |
| posting_tags        | posting (1:1)                                                                                    | content_hash read, role, level, years_min, arrangement, countries[], skills[], evidence, tagger_version, ai_path, ai_sources, ai_fallback (+ detail), tagged_at                                                              | posting (primary key)                                                                                                   |
| catalog_ai_spend    | one posting read by the catalog model, or one batch of form questions categorised (posting null) | day (UTC), posting, reserved_usd, cost_usd, calls, input/cached/output tokens, reserved_at, settled_at                                                                                                                       | day                                                                                                                     |
| question_categories | question of real application forms, by question key                                              | question, kind, options (`jsonb`), first_seen_at; category (an id of `packages/shared/src/question-categories.ts`, or `unknown`), subject, confident, set_by (categorizer version), categorized_at                           | question_key primary key; partial index on the ones with no category                                                    |

`question_categories` holds no user's data: the employer's words, and what the question asks. `pnpm question-inventory` adds the questions of the repo's saved forms, of users' past fills (their words only, never who saw them) and, with `--sites N`, of open Greenhouse and Workable forms; `pnpm categorize-questions` puts each in a category with the Claude Code CLI, 25 a call, under the catalog's daily cap (`CATALOG_AI_DAILY_USD`, counted in `catalog_ai_spend`). The category ids are data, not a `CHECK` list (migration 0022): one taken off the list reads as unknown. Autofill reads it with no model. Eval 8 measures it.

Boards are added by `boards import` from a CSV list (`ats,slug,company`, or with a fourth column `region`): as `active`, with the company of that exact name if one is stored (the oldest), else a new one, and with the line's region (`global` when empty; `eu` only for Lever, whose EU boards answer only on `api.eu.lever.co`). A board already stored is never changed, its region included, and two loads at once take turns on one advisory lock.

`postings` keeps non-developer postings as a small row with no description, so the daily fetch skips the ~270k it has already judged and only re-reads one whose `content_hash` changed.

`posting_tags` holds each posting's tags; the attach step copies them to its job (below). The fetch writes the code rules' tags for each new or changed posting, and for one that an older version of the rules tagged, in its own transaction; the queued AI tagger (ADR 012) then rewrites the row only while the posting's `content_hash` still equals the one it read, and only when something differs (rule 3). `tagger_version` says which rules, model and prompt made the tags (`code-v2`, or `code-v2+claude-haiku-5-5/prompt-v4`), and `ai_fallback` says why the model's tags were not used: `model_error`, `invalid_reply` or `over_cap`, with a short detail that never holds the prompt or the reply. A non-developer posting keeps only its role tag, so its row stays small. When the model's role turns a posting into a developer posting, or out of one, the posting's verdict follows. The posting text the AI tagger reads travels in its queue job, so the catalog still keeps no description on a posting row.

**Attach: one job per opening.** Every open developer posting points to one open job (`postings.job_id`), chosen by the pair rule (data rule 2, ADR 013). The step runs in the same transaction as the fetch that read the posting, and as the AI-tag job that changed its tags or verdict, because both have the posting's text in hand; the catalog keeps no posting text, so nothing else could make its print.

- **The print.** Each attached posting stores what the pair rule compares (migrations 0006, 0011): its dedup key (company + cleaned title + place), a sketch of its text (the 512 smallest hashes of its 5-word runs, at most 2 KB), its requisition numbers (at most 5, each "company|id"), its places (one bare name per place its key holds, at most 16) and the places it names for itself (its places, the towns its location text lists, and the places a short sentence of its text gives with "or" as alternatives to one of its own; at most 64). All five are set together, or all are null on a posting not judged by the current rule. Migration 0011 cleared every print, since the requisition formats changed with it.
- **The pair rule** (`domain/dedup/same-opening.ts`). Two postings are weighed as one place when they have one key, or one company and title in two places one of them names for itself (decision 14 (a), `domain/dedup/place-ties.ts`). They are one opening when they are weighed as one place and have a re-post's text (at least 0.98 of the text shared on one board or in two places, at least 0.1 across two boards with one key), or when one company states one requisition number in both. Two places with nothing tying them stay two openings, even with identical text.
- **Which job** (`domain/jobs/place-postings.ts`). The rule is not transitive, so a job is judged by all its open postings. A posting stays on its job while another posting of it is its opening (or has no print yet), unless a posting of it on the same board with the same title, in any place, is not its opening: that is another opening's job. Otherwise it joins the open job holding its opening that shares the most text (then the oldest); alone on its job, it keeps the job while its own key stays the same; otherwise its own closed job opens again, when its key is still that job's, or a new job is created. Candidate jobs are found through the stored prints (by company and title in any place, or by requisition), never by reading other postings' text.
- One key may hold two open jobs: two openings with one title and place on one board (MongoDB's two Paris openings in the eval 5 tune split).
- A changed posting stays on its job while it is still its opening. A new title or place gives a new key: the posting leaves, and the old job closes if nothing else keeps it open. When it closes, every user's card on it, with its answers and last fill, and every "not for me" go to the posting's new job in the same transaction, so an employer's edit never leaves an application on a closed job while the same opening looks new. A user who already has a card on the new job, or hid it, keeps both as they are.
- A posting that is no longer a developer posting (by the code rules at fetch time, or by the model later) leaves its job.
- A job with no open posting left closes. This is the one code path that closes a job, whether a posting left the board, changed its opening or stopped being a developer posting.
- A closed posting keeps pointing to its job. When the same posting is listed again, that job is reopened, unless an open job holds its opening by then. A different posting of the same opening that comes after the job closed starts a new job, so a role posted again months later is not mixed with the old one's tracker history.
- Developer postings saved without a job (before this step existed), or with no print (attached before the pair rule, or cleared by a migration that changed what the print holds, as 0011 did), are attached by the next fetch of their board, even when unchanged; meanwhile they keep their jobs. `pnpm attach-backlog [--dry-run]` counts both by board and queues those fetches now; once they have run, it finds nothing, and attaching postings already judged writes nothing.

**Which posting's tags a job shows.** A job copies all its tags, the words behind them (`evidence`) and `tagger_version` from one posting, its lead, never mixing fields across postings:

1. a posting the model read (a model path and no fallback) beats one with code tags only;
2. then the posting tagged last (`posting_tags.tagged_at`);
3. then the lowest posting id.

So a job keeps the model's reading while a second board's copy of the opening has only code tags, and takes the second copy's tags once the model reads that copy too. The title, description and excerpt come from the lead posting when its text is in hand; when it is not (the lead changed because another posting left), the job keeps its text, which describes the same opening. `posted_at` is the earliest date seen among its postings. A job row is written only when one of these values differs (rule 3).

**Concurrent attaches.** Two boards can list one opening at the same moment. Each transaction locks its posting rows, then takes one advisory lock per company key (the company part of the dedup key), all in one sorted pass, and only then reads and writes jobs, so the transactions of one company take turns and two that meet several companies in opposite orders cannot wait on each other. The lock is per company, not per key, because one requisition, or one title in two tied places, joins postings of two keys; and since one key may hold two openings, no unique index can stand behind it (ADR 013). Integration tests on real Postgres run 12 fetches of one opening's boards at once, 12 transactions attaching one opening's postings under two keys at once (joined by a requisition, or by places its text names), 12 AI-tag jobs and a fetch at once, a close racing an attach, and an AI-tag job attaching a posting between a fetch's read of its board and its write.

**The shortlist reads** (ADR 005, migration 0008):

- `jobs.title_words` is a generated column: the database computes it from the title (ASCII letters lower-cased, "back end" / "front-end" / "full stack" joined, split on anything but a-z, 0-9, + and #), equal to `titleWords()` in `modules/shortlist/domain/title-words.ts`; a test compares the two on every tune title. Nothing writes it.
- `title_word_weights` holds every open title word's weight, rewritten only where a weight changed and pruned of words no open title holds (rule 3), by the worker daily at 12:00 UTC (10 hours after the 02:00 fetch starts) and by `pnpm title-weights`.
- `postings.posted_at` is the date the posting's board gives (null when it gives none), written by every fetch. A job's **listing date** for "posted within N days" is the newest of its open postings' dates, an undated posting counting from its `first_seen`; `jobs.posted_at` stays the earliest. Migration 0008 copied the job's date onto each posting saved before it that was its job's only posting.

`catalog_ai_spend` is the daily spend cap's ledger. A worker reserves a posting's share before it calls the model and settles the cost the CLI reported afterwards (API list-price equivalent); an unsettled reservation, or a call that failed or reported no cost, counts at its reserved amount. The check against `CATALOG_AI_DAILY_USD` and the reservation happen under one advisory lock per UTC day, so several workers cannot pass the cap together. The cap can be passed only by what the calls in flight cost beyond their reservations. Both tables are shared catalog data with no user in them, so rules 1, 6 and 7 do not apply; rules 3 and 5 do (CHECK lists for `role`, `level`, `arrangement`, `ai_path` and `ai_fallback`, equal to the TypeScript constants and compared by a test; `timestamptz` for every time; non-negative amounts and tokens).

**Sign-in (migration 0007, ADR 009)**

| Table                   | One row per                         | Main columns                                                                                                | Indexes                                       |
| ----------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| users                   | person                              | id (random uuid), email (trimmed, lower case), created_at                                                   | email unique                                  |
| user_identities         | way a user signs in                 | user, provider (`google` / `email`), subject (Google's `sub`, or the email)                                 | (provider, subject) unique; user_id           |
| sessions                | signed-in browser                   | user, token_hash (SHA-256, 32 bytes), created_at, last_seen_at, expires_at, absolute_expires_at, revoked_at | token_hash unique; (user_id, created_at)      |
| email_sign_in_tokens    | email link sent                     | selector, verifier_hash (SHA-256), email, created_at, expires_at (15 min at most), used_at                  | selector unique; email; expires_at            |
| google_sign_in_attempts | "Continue with Google" not finished | state_hash (SHA-256), nonce, code_verifier (PKCE), created_at, expires_at (10 min at most)                  | state_hash (primary key); expires_at          |
| sign_in_rate_limits     | email-link requests in one window   | scope (`email` / `ip`), key_hash (SHA-256 of the email or IP), window_start, hits                           | (scope, key_hash, window_start); window_start |

- No secret is stored as itself: a session token, the secret half of an email link and a Google state are kept only as SHA-256 hashes, and the database refuses any other length.
- `user_identities` and `sessions` are per-user tables (rules 1, 6, 7).
- An email link may name an address no user has yet, since a link signs up as well as in. So `email_sign_in_tokens` has no `user_id`, and account deletion removes its rows by email, along with the email's rate-limit windows.
- A session's `expires_at` slides forward at most once an hour (rule 3) and never passes `absolute_expires_at`, which is at most 30 days after sign-in (a CHECK).
- Expired links and attempts, and rate-limit windows over a day old, are deleted as new ones are written. A new session deletes its user's sessions that can never sign in again. The worker's daily clean-up (below) deletes the rest a day past their expiry: links, attempts and windows no new request cleared, and sessions expired or revoked over a day ago, such as those of a user who never signs in again.
- `provider` and `scope` have CHECK lists equal to the TypeScript constants (`domain/providers.ts`), compared by a test.

**The signed-in shortlist (migration 0009, ADR 005)**

| Table         | One row per                    | Main columns                                                                                                                                       | Indexes                       |
| ------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| saved_filters | user                           | roles[] (at least one), levels[], countries[], remote, arrangements[], skills[] (the registry's names), posted_within_days, created_at, updated_at | user_id (primary key)         |
| hidden_jobs   | job a user marked "not for me" | user, job, created_at (no reason or note since migration 0013)                                                                                     | (user_id, job_id) primary key |

- Both are per-user tables (rules 1, 6, 7): `user_id references users on delete cascade`, the primary key leads with it, and both are in `USER_SCOPED_TABLES`.
- `saved_filters` holds the shortlist's filters (`packages/shared` `SavedFilters`). Its CHECK lists for roles, levels and arrangements equal the catalog's vocabularies, and a test compares them. It refuses an empty role list (rule 8), a country that is not two capital letters, more than 50 skills and a date window outside 1-365 days. No date means the api's default, the last 30 days.
- Skills are saved under the skill registry's names and turned into bits on each request, so a later registry change needs no rewrite. A saved skill the registry later retires is left out of the ranking and named in the answer (`retiredSkills`), not refused.
- Hiding a job takes no reason and no note (ADR 005): `POST /me/jobs/:id/hide` takes no fields, and the hidden jobs list shows the job and when it was hidden. Migration 0009 stored a reason from a short list and an optional note; migration 0013 dropped both columns and their CHECKs, keeping every row, so no hidden job came back. Hiding a job again writes nothing (rule 3) and keeps the first time it was hidden. Jobs are never deleted, so the job reference is a plain foreign key.
- `GET /me/shortlist` reads the hidden job ids through `userScoped` and passes them to the query as the jobs to leave out. An anti-join on `hidden_jobs` inside the raw shortlist SQL measured the same (below), but a raw query cannot run on `userScoped`, so it would be a second exception to rule 7.

**The profile, the CV and the work history (migrations 0014, 0015, 0016, 0018, ADR 016)**

| Table          | One row per            | Main columns                                                                                                           | Indexes               |
| -------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------- |
| profiles       | user who saved any     | field (from a fixed list, or none), answers (`jsonb`, by group), onboarded_at, field_notify_at, created_at, updated_at | user_id (primary key) |
| resumes        | user who uploaded a CV | file_name (1-200 characters), size_bytes (1 to 5 MB), sha256 (32 bytes), content (the PDF itself), uploaded_at         | user_id (primary key) |
| work_histories | user who saved one     | work, education (`jsonb` lists, in the user's order), updated_at                                                       | user_id (primary key) |

- All three are per-user tables (rules 1, 6, 7): `user_id references users on delete cascade` is the primary key, and all are in `USER_SCOPED_TABLES`. Deleting the account deletes the answers, the CV and the work history.
- `profiles.answers` holds the groups of `packages/shared` `ProfileAnswers` (home, contact, citizenships, workCountries, work, background, pay, voluntary, notes). A group never saved is absent: nothing is filled in by default, and blank means Autofill leaves the question for the user. A PATCH replaces each group it names whole and keeps the others; the row is held (`for update`) while it is written, so two saves at once keep each other's groups. The database refuses answers that are not a JSON object or are over 32 KB.
- `profiles.field` is a broad field of work: `software`, `sales_marketing`, `finance`, `healthcare`, `arts_media`, `law` or `education_social`. Only `software` is supported today; the others are kept so we know what people asked for. Its CHECK list equals `FIELDS` in `packages/shared`, compared by a test. Migration 0015 replaced 0014's developer-only list (`ai_ml`, `data`, `infrastructure`, `security`, `quality`, `customer_engineering`, `management`) and turned each of those into `software`; its down clears the new fields other than `software` to null. `onboarded_at` is set once, by the first PATCH with `onboarded: true`, and never moved.
- `profiles.field_notify_at` is when the user asked to be emailed once their field gets jobs (`notifyWhenFieldOpens` on `PATCH /me/profile`), null when they have not. It is only for a field with no jobs yet: the api refuses asking (400 naming `notifyWhenFieldOpens`) while the field, as the patch leaves it, is `software` or none, and a CHECK refuses the same. Asking again keeps the first time (rule 3); `false` clears it; a patch that changes the field to another value clears it, unless the same patch asks again, which is a new request timed then. Saving the same field again changes nothing. The profile answers only whether you asked (`notifyWhenFieldOpens: true`), never when. It is on the profile row, so deleting the account deletes it (rule 1). Migration 0016 added it; its down drops it.
- `resumes` holds the PDF as uploaded, always `application/pdf`, so there is no content-type column. The database refuses a `size_bytes` that is not the content's own length. Reading the CV's details (`GET /me/profile`) never selects `content`. Its text is read only when asked for and never stored (ADR 016).
- `work_histories` holds the jobs and schools forms ask for (`packages/shared` `WorkHistory`: at most 30 and 15), replaced whole by `PUT /me/work-history`. The database refuses a value that is not a list, `work` over 256 KB and `education` over 64 KB; the api counts the same way first, so a long history gets a 400 and not an error. Saving the same lists again writes nothing and keeps `updated_at` (rule 3). A writer may send the `updated_at` it started from (`basedOn`): the check and the write are one statement, so a save from an older reading answers 409 `changed` and never replaces what it has not seen.

**Saved answers (migrations 0019 and 0021, ADR 016)**

| Table               | One row per                            | Main columns                                                                    | Indexes                                     |
| ------------------- | -------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------- |
| saved_answers       | question a user answered for every job | user, question_key, question, answer, source_job_id, source_company, updated_at | (user_id, question_key) primary key         |
| application_answers | question a user answered for one job   | user, job, question_key, question, answer, updated_at                           | (user_id, job_id, question_key) primary key |

- Both are per-user tables (rules 1, 6, 7). `question_key` is `questionKey` of `packages/shared`, so one question asked in two spellings is one row, and two that differ in a currency, `<`, `>`, `%` or a word of any script are two; it is never empty. The keys are stored, so a change to `questionKey` after the first release with these tables needs a migration that writes them again.
- `application_answers` belongs to the job's card (`applications`) and goes with it.
- `source_job_id` and `source_company` (migration 0021) say which job's form an answer for every job was typed on, and that company's name then; both are set or both are empty (a CHECK), and the company is 1 to 300 characters. An answer saved from the profile page, or before 0021, has none; changing one there keeps it. The extension never fills an answer whose text names the company it was saved at into another company's form (`answers/saved.ts`). Undoing an answer saved from a form (`POST /autofill/jobs/:jobId/answers/undo`) puts back what was kept before only while the row still holds the undone answer, so a later change stays.
- A notice period or a pay asked for, saved from a form with its answer, fills `profiles.answers` only where that field is empty (`profile/domain/facts.ts`); Undo empties it again only while it still holds that value.
- At most 300 answers for every job and 100 a job (`MAX_SAVED_ANSWERS`, `MAX_JOB_ANSWERS`), counted in the transaction that saves them, after it locks the user's row and, for one job, the card. An answer saved again as it was keeps its date (rule 3).

**Filling forms (migration 0019, ADR 018)**

| Table         | One row per                         | Main columns                                                                                                                                                               | Indexes                       |
| ------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| autofill_runs | job whose form the extension filled | state (`filling`, `needs_check`, `filled`, `failed`), failure, filled, total, needs_you (`jsonb`: questions left), questions (`jsonb`: the form's), started_at, updated_at | (user_id, job_id) primary key |

- A per-user table (rules 1, 6, 7) that belongs to the job's card and goes with it. Its CHECK lists equal `AUTOFILL_STATES` and `AUTOFILL_FAILURES` in `packages/shared`, compared by a test.
- Only the last fill is kept. A report changes the row while it holds the user's row and then the card, the order in which deleting the account takes them. Only a fill's first report ("filling", nothing counted yet) creates a missing card, so a card the user removed does not come back when the form's tab is closed. "Filling" after a run ended starts a new one with a new `started_at`, and `questions` stays until a report gives them again (`modules/autofill/domain/run.ts`).
- It holds questions, never answers. `needs_you` is cut to 3,000 characters in all, because the tracker sends it with every card. The database refuses `needs_you` over 128 KB, `questions` over 1 MB, and a failure on a run that did not fail.

**The tracker (migration 0017)**

| Table        | One row per                             | Main columns                                                                                                                                  | Indexes                                                                    |
| ------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| applications | job a user saved or applied to (a card) | stage (`saved`, `applied`, `interviewing`, `offer`, `rejected`, `closed`), closed_reason, saved_at, applied_at, applied_how, stage_changed_at | (user_id, job_id) primary key; (stage_changed_at) where stage is `applied` |

- A per-user table (rules 1, 6, 7). Its CHECK lists equal `APPLICATION_STAGES`, `CLOSED_REASONS` and `APPLIED_HOW` in `packages/shared`, compared by a test. The database also refuses a closed card with no reason, a reason on a card that is not closed, an Applied card with no date, and a date before the card was saved.
- A card can move from any stage to any other (`modules/tracker/domain/card.ts`); a move to the stage it is in writes nothing (rule 3). The first move to `applied` records when and how it was learned (`by_hand`, `extension` or `assistant`), and later moves keep both, except a move back to `saved`: that says the user did not apply, so both are cleared and the next move to `applied` sets them. A card moved straight to a later stage keeps `applied_at` empty: the date is not guessed.
- Hiding a job ("not for me") takes its card off the tracker while it is only `saved`; a card past that stays on it. The row, its answers and its fill are kept, and come back when the job is shown again. Until then nothing finds or changes that card, and saving the job is refused. Saving and hiding lock the user's row first (`src/database/hold-user.ts`), so the two take turns.
- The worker closes `applied` cards on which nothing changed for 30 days (`no_reply`), once a day. A later reply is one move away.
- Removing a card deletes its row and, with it, the answers kept for that job only (`application_answers`) and its last fill (`autofill_runs`; both migration 0019). The list of cards gives the number of answers (`keptAnswers`), never their text: `GET /me/applications/:jobId/answers` does, and `PUT` and `DELETE` there change and delete one. `GET /me/job-answers` lists every answer kept for one job, with its job, for the profile page. A fill that has said nothing for 2 minutes, or has waited at a bot check for an hour, reads as timed out.
- At most 2,000 cards a user (`MAX_APPLICATIONS`), counted after the user's row is locked: one more is 409 `too_many`.

**The MCP server's OAuth (migration 0010, ADR 014)**

| Table                      | One row per                                       | Main columns                                                                                                                                               | Indexes                                          |
| -------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| mcp_clients                | client: registered here, or a metadata document   | id (`jfm_…`, or the document's https URL), kind (`registered` / `metadata_document`), name, uri, redirect_uris[], created_at, refresh_after                | id (primary key); created_at of registered       |
| mcp_authorization_requests | request waiting on the consent page (no user yet) | id_hash (SHA-256), client, redirect_uri, code_challenge, scopes[], resource, state, created_at, expires_at (10 min at most)                                | id_hash (primary key); expires_at                |
| mcp_grants                 | connection: one user's approval of one client     | user, client, scopes[], resource, created_at, revoked_at, revoked_reason                                                                                   | id (primary key); (user_id, created_at)          |
| mcp_authorization_codes    | code (single use)                                 | code_hash (SHA-256), user, client, redirect_uri, code_challenge, scopes[], resource, created_at, expires_at (10 min at most, issued for 1), used_at, grant | code_hash (primary key); (user_id, created_at)   |
| mcp_tokens                 | access or refresh token                           | token_hash (SHA-256), grant, kind (`access` / `refresh`), created_at, expires_at (1 hour / 30 days at most), used_at (refresh only)                        | token_hash (primary key); (grant_id, expires_at) |
| mcp_rate_limits            | requests in one window                            | scope (`connection` / `registration`), key_hash (SHA-256 of the grant id or the IP), window_start, hits                                                    | (scope, key_hash, window_start); window_start    |

- No secret is stored as itself: a consent request id, a code and each token are kept only as SHA-256 hashes, and the database refuses any other length.
- `mcp_grants` and `mcp_authorization_codes` are per-user tables (rules 1, 6, 7). Tokens belong to a grant and go with it (on delete cascade); they hold no user id of their own. Consent requests have no user yet. Clients are shared, with no user in them.
- The authorization store finds who holds a code or token by its hash, before any user id is known, so it runs on the plain handle like identity's sign-in store (rule 7's exceptions). The user's own list of connections, disconnecting one and logging out everywhere run on `userScoped`.
- A code is used once and kept, used, until it expires, so a second use is recognised (and revokes the grant it made). A refresh token is used once and kept, used, until it expires, so its reuse is recognised (and revokes its grant). Expired tokens of a grant are deleted when it rotates; expired consent requests and codes when new ones are written; rate-limit windows over a day old when a new window starts. The daily clean-up (below) deletes what is left behind.
- `mcp_rate_limits.scope` is `connection`, `registration` or, since migration 0012, `authorize` (authorization requests per client IP, ADR 014).
- `scopes` lists hold `MCP_SCOPES`: the six an assistant may have, and `autofill`, the extension's own (migration 0020, ADR 018). Its down takes the new ones off every connection and drops a connection left with none. `resource` says which of the server's two resources a connection is for, and its tokens work only there.
- CHECK lists for `kind`, `revoked_reason`, the token `kind`, the limit `scope` and every `scopes` list equal the TypeScript constants (`modules/mcp/domain/vocabulary.ts`, `scopes.ts`), compared by a test.

**Expired rows (the worker's daily clean-up)**

Once a day (04:30 UTC) the worker deletes rows that stopped being any use, in batches of 1,000 rows (of connections, for tokens), each its own statement, so no lock is held for long, and logs the count per table. Run again, it deletes nothing. Margins are past each row's expiry (`modules/platform/domain/expired-rows.ts`):

| Table                      | Deleted when                                                                                         | Deleted before by                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------ |
| email_sign_in_tokens       | expired over a day ago                                                                               | a new link request                   |
| google_sign_in_attempts    | expired over a day ago                                                                               | a new link request, or its own use   |
| sessions                   | expired (idle, or at its cap) or revoked over a day ago                                              | only that user's next sign-in        |
| sign_in_rate_limits        | window started over a day ago                                                                        | a new link request                   |
| mcp_authorization_requests | expired over a day ago                                                                               | a new authorization request          |
| mcp_authorization_codes    | expired over a day ago (used ones are kept until then, for reuse detection)                          | a new code                           |
| mcp_tokens                 | all its connection's tokens: once the newest expired over a day ago                                  | that connection's next rotation only |
| mcp_grants                 | revoked over 30 days ago (its tokens go with it)                                                     | nothing                              |
| mcp_rate_limits            | window started over a day ago                                                                        | a new window                         |
| mcp_clients                | no connection holds it, and registered over 30 days ago, or a document due for a read over a day ago | a new client                         |

A used refresh token revokes its connection when it comes back, so a connection's tokens are kept, used ones included, while any of them lives. A connection that is not revoked is never deleted, even with no tokens left; the account page lists it as expired once none of its tokens can be used, until the user disconnects it (ADR 014). The clean-up runs on the plain database handle across all users, choosing rows only by their expiry and reading no one's data: the third exception to data rule 7. pg-boss deletes its own finished jobs after a day.

**Per user, and Prepare (planned)**

| Table                                   | Main columns                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| profile facts                           | the user's facts and CV bullets, read from the stored CV (ADR 016)                                                                   |
| user_jobs                               | jobs already seen ("not for me" and saved jobs are above)                                                                            |
| form_questions                          | per posting: the application form's questions (json), fetched_at; today they are kept per user, with the last fill (`autofill_runs`) |
| prepared_applications, prepared_answers | one per job prepared; per answer: field, kind, answer, source, what it cites                                                         |

**Machinery:** pg-boss's own tables (schema `pgboss`; an AI-tag job carries one posting's text and is deleted a day after it finishes) and, later, LangGraph's checkpoint tables for the built-in quota (ADR 010).

## Design rules

Code and tests cite these as "data rule N".

1. **Account deletion reaches every copy.** Every per-user table has `user_id references users on delete cascade`, and a test checks this for every table with a `user_id` column. Rows keyed by the email instead of the user (unused email links, rate-limit windows) are deleted with the account. Agent checkpoints are deleted by our code when a run is ready, and on account deletion. pg-boss keeps finished jobs for 1 day. The "where user data lives" list is the database catalog itself: the deletion test (`modules/identity/interface/sign-in.int.spec.ts`) searches every column of every table for the user's id, email and the email's hash, so a table added later is covered. Before the deletion it checks that every table in `USER_SCOPED_TABLES` holds a row of that user, so a new per-user table cannot pass by being empty: its test data must be added there first.
2. **One job per opening.** Two postings are one opening when they share the dedup key (company + cleaned title + place), or one company and title in places one of them names as alternatives, and a re-post's text; or one company's requisition number (the pair rule, ADR 013); `postings.job_id` points to the opening's job, and `jobs.dedup_key` is the key of the posting that opened it. Too loose merges London and Berlin; too strict shows one job twice. Measured by eval 5 (`docs/evals.md`).
3. **Write only what changed.** No daily `last_seen` on postings: `boards.last_fetched_at` records the fetch, a posting missing from a successful fetch gets `closed_at`, and a posting is rewritten only when its `content_hash` changes.
4. **Skill positions are fixed forever.** `skills.bit` never changes. A new skill takes the next free position; a removed skill is retired and its position never reused. The database refuses to delete or truncate skills.
5. **The database refuses bad data.** Primary keys everywhere; unique keys on natural identities; `CHECK` lists for `status`, `stage`, `level`, `role` and `verdict`; `NOT NULL` where a value is required; `timestamptz` for every time.
6. **Per-user indexes lead with `user_id`.**
7. **No user sees another's data.** Every per-user query goes through a repository method that takes the `userId` first and runs on `userScoped(db)` (`apps/api/src/database/user-scope.ts`).
   - That handle refuses, before the query is sent, a query on a per-user table without `<user column> = <value>` joined by AND, a raw query, an insert with no user, and an update that moves rows to another user.
   - `USER_SCOPED_TABLES` lists the per-user tables. A test keeps it equal to the tables with a `user_id` column.
   - The exceptions are the stores that find who a user is before there is an id to filter on: identity's sign-in store (by email link, Google subject or session token, ADR 009) and the MCP authorization store (by code or token hash, ADR 014); the worker's daily clean-up of expired rows, which deletes by expiry alone and reads no one's data; and the worker's daily closing of tracker cards with no reply, which picks cards by their stage and date alone and reads no one's data; and the attach step's move of cards and hidden jobs from a closed job to the one its posting went to (`KyselyUserWork`), which picks rows by their job alone and reads no one's data; and the site owner's counts (`GET /owner/stats`, `KyselySiteCounts`), which count and group every user's rows and return numbers only, never a row, id or email. That one runs on `acrossAllUsers(db)` (`user-scope.ts`), the plain handle under a name a test (`across-all-users.spec.ts`) keeps to that one file, and its answer is parsed by a strict schema of counts before it is sent.
   - A test signs in as user B and asks for user A's data. The answer is 404, the same as for a row that does not exist, never 403 (eval 13). Over MCP, user B's token likewise never reads or changes A's filters, hidden jobs, tracker, answers, CV, work history or connections.
   - Postgres row-level security is the upgrade if this layer is ever bypassed.
8. **The API refuses a shortlist with no filters.** No role gives a 400, before any query; no date adds "last 30 days" of listing dates (ADR 005).
9. **"Why us" reads only the company's open postings.**
10. **A restore is rehearsed before launch:** a point-in-time restore to a branch, with row counts compared.

## Retention

- **Closed jobs:** the description and excerpt are deleted; the row keeps company, title, link, tags and dates, so trackers and old prepared answers still point to it. A reopened job gets its text back from the posting that reopened it.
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

The shortlist as built (`GET /shortlist`), measured locally with `pnpm seed-catalog` (a made-up catalog of the same shape: 56,000 open jobs, 342,515 postings, about 15,200 listed in the last 30 days) and `pnpm bench-shortlist`, p50 / p95 of the whole request (weights, query, reasons):

| Request (one user)       | p50 / p95  |
| ------------------------ | ---------- |
| Typical filters          | 12 / 13 ms |
| Role + level, any place  | 19 / 20 ms |
| Every role, last 30 days | 44 / 46 ms |
| One role, last 365 days  | 21 / 22 ms |

With the four requests mixed, 8 users at once took 48 / 113 ms and 20 users at once 104 / 311 ms. The existing indexes serve it (`EXPLAIN (ANALYZE, BUFFERS)`); an index on the listing date made no request faster. Eval 14 (p95 < 500 ms on Neon at 0.25 CU) is not measured yet.

A signed-in user's shortlist (`GET /me/shortlist`'s use case: the saved filters, the hidden job ids, then the query), with 500 hidden jobs, the shape's 500 top-ranked ones (`pnpm bench-shortlist --hidden 500 --runs 100`; the typical shape has only 268 jobs, so all of them were hidden), against the shortlist with none hidden in the same run:

| Request (one user)       | None hidden | 500 hidden, ids sent to the query | 500 hidden, anti-join (comparison only) |
| ------------------------ | ----------- | --------------------------------- | --------------------------------------- |
| Typical filters          | 12 / 14 ms  | 11 / 16 ms (268 hidden)           | 11 / 14 ms                              |
| Role + level, any place  | 19 / 28 ms  | 19 / 21 ms                        | 18 / 22 ms                              |
| Every role, last 30 days | 43 / 58 ms  | 43 / 55 ms                        | 42 / 45 ms                              |
| One role, last 365 days  | 21 / 24 ms  | 21 / 23 ms                        | 20 / 22 ms                              |
| All four                 | 20 / 49 ms  | 21 / 44 ms                        | 20 / 42 ms                              |

Leaving out 500 ids costs nothing measurable. The anti-join was no faster: the same on this run, and slower on an earlier run of 40 a shape (36 / 37 ms against 19 / 22 ms for role + level).
