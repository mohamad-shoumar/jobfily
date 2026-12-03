# ADR 012: AI runs in three places, each paid for by whoever it serves

**Status:** accepted, 2026-12-03

**Context:** without AI, Jobfily would be one more job filter. With AI, the question is who pays for it. Asking users for an API key is expensive for them and adds setup, and running every user's AI on our servers doesn't scale for a free product.

**Decision:** AI does three jobs, and each job sits where its cost belongs.

1. **The catalog: our AI, once per job, shared by everyone.** Each new or changed posting is read once by a low-cost model, which tags role, level, years, place, arrangement, visa and skills. The model is Claude Haiku, run through the Claude Code CLI (`claude -p` with no tools, no settings files and an empty working folder); it sits behind the `TagModel` port (`application/ports/tag-model.ts`), so another model or provider can take its place without touching the tagger. Every tag must quote the posting, and code checks each quote before it is stored; a tag whose quote isn't found is replaced by the code rules' tag for that field when that one passes the same check, else stored as "not stated" (role is never "not stated", so it always has a checked tag to fall back on; `domain/tagger/merge-tags.ts`). For arrangement and countries, the model's "not stated" also gives way to a code tag that passes the check: on the tune set the model sometimes left out arrangement words and well-known cities that were there, and where it did, the code tag was right far more often than not (countries: 27 fixed, 1 broken with prompt v4; arrangement: 9 and 1 with v3, about even with v4). Years and level keep the model's "not stated": there the same rule also brought in years the posting does not require, and a made-up year is the one error with a target of zero (amended 2026-12-03; counts in `evals/tagger/README.md`). The code rules stay as a cheap first pass and as the fallback. Only postings that may be developer jobs get a full read; the rest get a short title-only check, which keeps the monthly cost small (measured by eval 12, from the cost the CLI reports for each call at API list price).
2. **Personal work: the user's own assistant, through MCP.** Jobfily is an MCP server (ADR 009) that the user adds to Claude or ChatGPT. Their assistant searches the catalog, reads postings, ranks them against the user's profile, and writes the tailored CV and answers. It runs on the user's existing plan, at no cost to us. Whatever it writes comes back through our tools, and the server's fact check decides what is stored (ADR 010).
3. **Later: a small built-in quota** for users with no Claude or ChatGPT plan, on a low-cost model we pay for.

**Rejected:** user API keys (ADR 006); running per-user ranking or writing on our servers for every user.

**Consequences:**

- Catalog quality no longer depends on hand-tuned word lists alone; the evals (1-3) judge the combined tagger.
- Personal AI works only while the user is talking to their assistant; nothing runs in the background on their plan. Background work is limited to the shared catalog.
- The assistant's usage counts against the user's plan limits.
- Plan availability, as checked on 2026-12-03 (it changes often; re-check before launch): Claude accepts a custom connector by URL on Free (one connector), Pro and higher plans. In ChatGPT, Free, Plus and Pro users can use apps from ChatGPT's app directory, so Jobfily must pass OpenAI's app review; adding an unlisted connector by hand appeared limited to business plans, and apps launched without the EEA, Switzerland and the UK.
- Our server never uses a user's subscription itself; only their assistant calls us.
