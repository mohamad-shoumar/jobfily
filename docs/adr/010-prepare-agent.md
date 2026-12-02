# ADR 010: Prepare is a LangGraph agent with checkpoints, a fact check and a hard limit

**Status:** accepted, 2026-11-30

**Steps:**

1. Load the job, its real form questions, the profile, the answer bank and company passages.
2. Fill what the profile and answer bank answer directly (code).
3. Match reworded questions (AI).
4. Tailor the CV, each line naming the profile bullet it comes from (AI).
5. Write open answers, with "why us" citing passages (AI).
6. Fact check (code): every number, skill, employer and quote must exist in the sources.
7. Revise at most 2 times.
8. Ask the user for all missing facts at once.
9. Ready.

**Rules:**

- Every answer is stored with its question, field type and source (profile, answer bank or AI).
- A line that fails the fact check twice is dropped and asked as "needs you".
- State is checkpointed in Postgres after each step. The key is not, so a run that fails on the key resumes from the last finished step.
- Limit per job: 8 AI calls and 100k tokens. The cost estimate is shown before a job or batch starts.

**Form questions ahead of time:**

- Greenhouse: its API.
- Workable: its public form endpoint.
- Lever: its apply page.
- Ashby: its job-page endpoint, only for jobs being prepared, cached and slow.

**Measured by:** fact-check pass rate; 0 invented facts on the Prepare eval; how often users edit an answer; cost and time per job.
