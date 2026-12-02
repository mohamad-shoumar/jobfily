# ADR 005: The shortlist is a query over checked tags

**Status:** accepted, 2026-11-29; updated 2026-12-03 (tags come from AI with checked quotes, ADR 012)

**Context:** decide which of about 56k open jobs fit a user, fast, with a reason they can read. Open-source job tools either don't measure matching against labelled data, or score every job per user with an LLM and give no reason that can be checked.

**Decision:**

- Each job is tagged once when it is stored (role, level, years, place, arrangement, skills), each tag with the words that decided it (ADR 012: AI with code-checked quotes, code rules as the first pass and fallback).
- Missing information never drops a job; only evidence against it does.
- The shortlist is one SQL query over those tags: role and level decide what is in; skills named in the posting and title words (rarer words count more) decide the order.
- Nothing is stored per user per job; the list is computed when the user opens it.
- Ranking against a user's whole profile, and "why this job fits me", is done by the user's own assistant over MCP, on top of this list (ADR 012).

**Rejected:** embeddings for the shortlist. They cost more storage, give no reason to show, and were not more reliable than tags.

**Measured by:** evals 1-4 (`docs/evals.md`).
