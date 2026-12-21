# ADR 012: AI runs in three places, each paid for by whoever it serves

**Status:** accepted, 2026-12-03

**Context:** without AI, Joblify would be one more job filter. With AI, the question is who pays for it. Asking users for an API key is expensive for them and adds setup, and running every user's AI on our servers doesn't scale for a free product.

**Decision:** AI does three jobs, and each job sits where its cost belongs.

1. **The catalog: our AI, once per job, shared by everyone.** Each new or changed posting is read once by a low-cost model, which tags role, level, years, place, arrangement, visa and skills. The model is Claude Haiku, run through the Claude Code CLI (`claude -p` with no tools, no settings files and an empty working folder); it sits behind the `TagModel` port (`application/ports/tag-model.ts`), so another model or provider can take its place without touching the tagger. Every tag must quote the posting, and code checks each quote before it is stored; a tag whose quote isn't found is replaced by the code rules' tag for that field when that one passes the same check, else stored as "not stated" (role is never "not stated", so it always has a checked tag to fall back on; `domain/tagger/merge-tags.ts`). For arrangement and countries, the model's "not stated" also gives way to a code tag that passes the check: on the tune set the model sometimes left out arrangement words and well-known cities that were there, and where it did, the code tag was right far more often than not (countries: 27 fixed, 1 broken with prompt v4; arrangement: 9 and 1 with v3, about even with v4). Years and level keep the model's "not stated": there the same rule also brought in years the posting does not require, and a made-up year is the one error with a target of zero (amended 2026-12-03; counts in `evals/tagger/README.md`). The code rules stay as a cheap first pass and as the fallback. Only postings that may be developer jobs get a full read; the rest get a short title-only check, which keeps the monthly cost small (measured by eval 12, from the cost the CLI reports for each call at API list price).
2. **Personal work: the user's own assistant, through MCP.** Joblify is an MCP server (ADR 009) that the user adds to Claude or ChatGPT. Their assistant searches the catalog, reads postings, ranks them against the user's profile, and writes the tailored CV and answers. It runs on the user's existing plan, at no cost to us. Whatever it writes comes back through our tools, and the server's fact check decides what is stored (ADR 010).
3. **Later: a small built-in quota** for users with no Claude or ChatGPT plan, on a low-cost model we pay for.

**How catalog tagging runs** (added 2026-12-03):

- **Code tags inline.** The daily fetch tags each new or changed posting with the code rules inside its own transaction and stores them in `posting_tags` with `tagger_version` `code-v2`. When a rule changes, its version does too, and an unchanged posting that older code rules tagged is tagged again by the next fetch of its board. A posting has its tags as soon as it is fetched, and a slow or failing model never holds up a fetch.
- **AI tags queued.** In that same transaction the fetch queues one AI-tag job per posting on pg-boss (ADR 003), keyed by posting and content hash. The job and the posting commit together, and the same content is never queued twice. The job carries the posting's text, since the catalog keeps no description on a posting row.
- **Written only when current.** The worker runs these jobs when `CATALOG_AI_TAGGER=claude-cli`; it is off by default, so tests, CI and a fresh clone never call a model. It runs `CATALOG_AI_CONCURRENCY` jobs at a time per process. It writes the merged tags only while the posting's content hash still equals the one the job read (a posting that changed again has its own newer job), and only when they differ (data rule 3). A posting already read by the same model and prompt at that hash is skipped without a call.
- **Fallback reasons are stored.** When the model's tags are not used, `ai_fallback` records why (`model_error`, `invalid_reply`, `over_cap`), and the code tags stay.
- **A daily spend cap.** `CATALOG_AI_DAILY_USD` caps each UTC day, counted from the cost the CLI reports at API list price (`catalog_ai_spend`).
  - Before calling the model, a worker reserves a fixed share for the posting. The check and the reservation happen under one advisory lock for the day, so several workers cannot pass the cap together. Afterwards the reported cost replaces the reservation.
  - A call that failed or reported no cost is charged the reservation. A model no call can reach (the CLI is missing, signed out or at its plan's usage limit) charges nothing: the posting is left unread, and the log says what to do (amended 2026-12-11).
  - Over the cap, no call is made: the code tags stay, `over_cap` is stored, and the job is queued again for 00:00 UTC the next day. It is not lost, and it is not retried in a loop.
  - The cap can be passed only by what calls in flight cost beyond their reservations.
- **Backfill** (amended 2026-12-11). `pnpm ai-backfill [--days N] [--limit N] [--dry-run]` reads recent open postings the model has not read, under the same cap, in its own process. It fetches their boards, which reads the text again, and hands each unread posting to the same use case the worker runs. It first queued those fetches for the worker, but any worker takes a fetch job, also one with the AI tagger off, and then nothing is read.
- **A deployed catalog is tagged from a maintainer's computer.** The servers have no CLI and no model key, so `pnpm tag-render` (`src/deploy/`) opens the Render database to that computer, runs the backfill on it and closes it again ([deploy-render.md](../deploy-render.md#12-tag-the-catalog-from-your-computer-optional)).

**Rejected:** user API keys (ADR 006); running per-user ranking or writing on our servers for every user.

**Consequences:**

- Catalog quality no longer depends on hand-tuned word lists alone; the evals (1-3) judge the combined tagger.
- Personal AI works only while the user is talking to their assistant; nothing runs in the background on their plan. Background work is limited to the shared catalog.
- The assistant's usage counts against the user's plan limits.
- Plan availability, as checked on 2026-12-03 (it changes often; re-check before launch): Claude accepts a custom connector by URL on Free (one connector), Pro and higher plans. In ChatGPT, Free, Plus and Pro users can use apps from ChatGPT's app directory, so Joblify must pass OpenAI's app review; adding an unlisted connector by hand appeared limited to business plans, and apps launched without the EEA, Switzerland and the UK.
- Our server never uses a user's subscription itself; only their assistant calls us.
