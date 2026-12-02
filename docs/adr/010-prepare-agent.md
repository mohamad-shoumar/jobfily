# ADR 010: Prepare writes with any model; the server's fact check decides what is kept

**Status:** accepted, 2026-11-30; updated 2026-12-03 (the user's assistant writes, through MCP)

**Context:** Prepare turns one job and the user's profile into a tailored CV and answers for the job's real application form. The writing is done by the user's own assistant through MCP (ADR 012), or later by our own low-cost model. Neither can be trusted not to invent things, so the rule that nothing is invented must live on our server, not in a prompt.

**Steps:**

1. The assistant calls `get_prepare_context`: the job, its real form questions, the profile, the answer bank and company passages (ADR 008). Questions the profile or answer bank answer directly come back already filled, by code.
2. The assistant writes the rest: the tailored CV, each line naming the profile bullet it comes from, and open answers, with "why us" citing passages.
3. It calls `submit_prepared`. The server's fact check (code) checks every line: each number, skill, employer, title, date and quote must exist in the cited sources.
4. Lines that pass are stored. Lines that fail come back with the reason, and the assistant may revise them at most 2 times; a line that still fails is dropped and asked as "needs you".
5. Facts the profile lacks are asked of the user all at once. Then the application is ready.

**Rules:**

- Every stored answer keeps its question, field type and source (profile, answer bank or AI), and what it cites.
- The fact check is the same code whichever model wrote the text.
- For our own future model (the built-in quota), the same steps run as a LangGraph agent in the worker, with checkpoints in Postgres and a hard limit per job of 8 AI calls and 100k tokens.

**Form questions ahead of time:** Greenhouse (its API), Workable (its public form endpoint), Lever (its apply page), Ashby (its job-page endpoint, only for jobs being prepared, cached and slow).

**Measured by:** evals 6-9 and 11 (`docs/evals.md`), run with a real assistant as the client: 0 invented facts stored, good lines dropped by the fact check ≤ 10%, every question answered or asked.
