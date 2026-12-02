# ADR 005: The shortlist is decided by code, with evidence

**Status:** accepted, 2026-11-29

**Context:** decide which of about 56k open jobs fit a user. It has to work for users with no AI key, and give a reason they can read. Existing open-source job tools either don't measure matching against labelled data, or score with an LLM and give no reason that can be checked.

**Decision:**

- When a job is stored, code tags its role, level and skills, each with the words that decided it.
- Missing information never drops a job; only evidence against it does.
- Role and level decide what is in. Skills named in the posting, plus title words (rarer words count more), decide the order.
- A plain "Software Engineer" title with no role word shows for a role only when its skills match.
- Nothing is stored per user per job: the list is a query run when the user opens it.

**Rejected:** embeddings. They cost more storage, give no reason to show, and were not more reliable.

**Measured by:** the tagger evals (`docs/evals.md`).

**Later, if the evals call for it:** an AI fit check on the top 50, for users with a key.
