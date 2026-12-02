# Evals

Every eval has a labelled set, a target, and a time it runs. Targets are set before the code is written, so a result can't move the goalposts.

## How the sets are built

- **Tune and hidden splits.** Each labelled set is split by company: about 2/3 is the **tune** split, which code is developed against (`evals/<name>/tune.json`). The other 1/3 is **hidden**: it is stored outside the repo and run only to judge a frozen commit. Rules tuned on the same jobs they are judged on look better than they are.
- **Hidden runs are rare and logged.** `pnpm eval <name> --hidden` needs `JOBFILY_HIDDEN_EVALS_DIR`. It runs once per frozen commit. A fail is reported and fixed with new tune data, never by tuning against the hidden items.
- **Labels quote their evidence.** Each label carries the exact words from the posting that support it, and the scorer checks that those words are really in the posting and really back the value. See [`evals/LABELLING.md`](../evals/LABELLING.md).
- **Two models label independently.** One model drafts each label with its quote; a second model from a different provider labels the same items without seeing the first. Items they disagree on go to a third pass that must quote the posting to settle them, and items still in dispute are dropped. If the two first passes disagree on more than 1 in 10 items, the instructions are fixed and the set is relabelled. Agreement rates are published with each set.
- **Made-up profiles only.** Prepare is evaluated with invented profiles, never a real person's CV.
- **Cheap to run.** Evals run in CI from recorded model replies (a missing reply fails the run instead of calling a model). Fresh model runs happen on demand, with a cost cap per run.
- **Known limit:** eval 5 keeps the strict company + title + place key on purpose; it misses its wrong-merge target (one company posting two different roles with the same title and city, or two companies sharing a name), and its CI job stays report-only.

## The evals

Evals 1-3 judge the whole tagger: code rules plus the catalog model (ADR 012). Evals 6-9 and 11 use a real assistant as the MCP client, since that is what writes in production (ADR 010).

| #   | What                                         | Labelled set                                                                                                                  | Target                                                                                               | Runs           |
| --- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------- |
| 1   | Tagger: role (14 categories + not developer) | ~300 jobs across the 4 boards and all categories, plus traps ("Mobile Veterinarian")                                          | ≥ 90% overall; each category ≥ 80%; non-developer jobs kept ≤ 2%                                     | CI             |
| 2   | Tagger: level, years, place, arrangement     | same set                                                                                                                      | level ≥ 85% (senior tagged entry ≤ 3%); years exact ≥ 90% and never made up; place/arrangement ≥ 90% | CI             |
| 3   | Tagger: skills                               | same set                                                                                                                      | precision ≥ 95%; recall ≥ 85%                                                                        | CI             |
| 4   | Shortlist order                              | 5 made-up users; each one's top 20 marked "would open" or not                                                                 | ≥ 80% "would open"; a job hidden though it fits = 0                                                  | CI             |
| 5   | Same job on two boards (data rule 2)         | ~100 look-alike pairs: same company, similar title                                                                            | wrong merges ≤ 1 in 100; missed duplicates ≤ 5                                                       | CI             |
| 6   | Prepare: nothing invented                    | 30 real jobs × 3 made-up profiles = 90 runs, written by a real assistant through the MCP tools                                | invented facts stored = 0; good lines dropped by the fact check ≤ 10%                                | before release |
| 7   | Prepare: every question handled              | the forms of the same 30 jobs                                                                                                 | answered or asked ≥ 95%; wrong field type = 0                                                        | before release |
| 8   | Prepare: reworded questions                  | ~100 form questions mapped to answer-bank entries ("When can you start?" = notice period)                                     | right entry ≥ 95%; a wrong match used = 0 (unsure → ask)                                             | before release |
| 9   | Prepare: cost and time                       | the 90 runs of eval 6                                                                                                         | 100% within 8 calls / 100k tokens; cost and time per job reported                                    | before release |
| 10  | "Why us" retrieval                           | 50 question ↔ passage pairs                                                                                                   | right passage in the top 3 ≥ 80%; embeddings only if hybrid beats full-text by ≥ 10 points           | before release |
| 11  | MCP                                          | 20 scripted tasks run in a real Claude and ChatGPT ("find backend jobs that fit my profile", "prepare job X", "mark applied") | ≥ 95% done right; another user's data returned = 0                                                   | before release |
| 12  | Catalog AI: checks and cost                  | the tagger set, plus one day of new postings                                                                                  | every stored tag quotes words found in the posting; cost per 1,000 postings reported                 | CI / nightly   |
| 13  | Safety                                       | user B asks for user A's data; deleted account searched everywhere                                                            | 0 leaks; 0 copies left                                                                               | CI / release   |
| 14  | Shortlist speed                              | real catalog on Neon at 0.25 CU                                                                                               | p95 < 500 ms                                                                                         | nightly        |

Eval 3's recall counts only labelled skills that resolve to a registry skill (aliases included), since a tagger can only answer with those; registry coverage (those / all labelled skills) is reported with no target, with the most frequent missing names.

Run one: `pnpm eval tagger` or `pnpm eval dedup`. Current results are in the README.
