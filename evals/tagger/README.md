# Tagger evals (evals 1, 2, 3)

`tune.json` here holds the tune split of the 300 labelled postings: an array of `TaggerLabel`
(`apps/api/src/evals/labels.ts`). The hidden split is never in this repo: it is
`$JOBFILY_HIDDEN_EVALS_DIR/tagger/hidden.json`, and is never read by whoever writes the tagger.

```
pnpm eval tagger                        # score the code tagger, then the AI tagger, on tune.json
pnpm eval tagger --tagger code          # one tagger: code, ai (production) or ai-only
pnpm eval tagger --sample 30            # 30 items spread over the set (cheap iterations)
pnpm eval tagger --json results.json    # also write the numbers for CI
pnpm eval tagger --hidden               # judge on the hidden split (logged locally in evals/hidden-runs.log)
```

The taggers are registered in `apps/api/src/evals/registry.ts`. Exit code: 0 every judged target
met, 1 a target failed, 2 could not run (bad arguments, no labels, nothing registered, recorded
model replies missing). With two taggers, each table is printed as soon as it is scored, so the code
tagger's numbers are shown even when the AI tagger can't run.

## The AI tagger (ADR 012)

| `--tagger` | What runs                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `code`     | the code rules alone (`tagPosting`)                                                                                           |
| `ai`       | production: code rules, then the title check or full read that routing asks for, model tags kept only when their quote passes |
| `ai-only`  | a full read of every posting, no title check, no code fallback: the model on its own                                          |

**Recorded replies.** The model is never called by default. Replies are read from
`replies/<PROMPT_VERSION>-<model>.jsonl` (one JSON line each: `hash`, `content` as the model sent
it, `usage`), keyed by a SHA-256 of the model name and the exact prompt. A reply that is missing
stops the run with exit 2, so CI never calls a model and never scores a half-recorded run. Any
change to the prompt text misses every recorded reply: bump `PROMPT_VERSION` in
`apps/api/src/modules/catalog/application/ai-tagger/prompts.ts` and record again. Replies go
through the same zod parse and quote check as production; only the HTTP call is replayed.

**Recording** needs `DEEPSEEK_API_KEY` in the environment and calls the model only for replies
that are not recorded yet, appending each one as it arrives (a stopped run keeps what it paid for):

```
DEEPSEEK_API_KEY=... pnpm eval tagger --tagger ai --record --sample 30 --max-usd 0.25
DEEPSEEK_API_KEY=... pnpm eval tagger --tagger ai --record --max-usd 1
DEEPSEEK_API_KEY=... pnpm eval tagger --tagger ai-only --record --max-usd 1
```

`--max-usd` (default 1) stops live calls once the run's recorded spend reaches it; a failed model
call stops the run too. A hidden run reads and writes its replies in
`$JOBFILY_HIDDEN_EVALS_DIR/tagger/replies/`, never in the repo.

**Extra numbers for the AI tagger:**

| Number                                                       | Target   | Counted over                                                                 |
| ------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------- |
| routing: developer jobs kept out of the full read            | reported | developer postings that stopped after the title check (listed by id on tune) |
| routing: non-developer jobs given a full read                | reported | non-developer postings that got a full read                                  |
| title check alone: developer jobs called not developer       | reported | the title check run on every posting; no valid answer counts as kept out     |
| title check alone: non-developer jobs sent on to a full read | reported | the same, for non-developer postings                                         |
| fallbacks to code tags                                       | reported | postings where the model gave nothing usable                                 |
| eval 12: stored tags failing the quote check                 | <= 0%    | every stored tag (five fields and each skill)                                |

Then tokens per posting and cost per 1,000 postings for each routing path, at the price in
`apps/api/src/modules/catalog/infrastructure/ai/price.ts` (DeepSeek's listed peak price; off-peak
is half). The prompts were written against the tune split only; numbers on tune may not hold on
unseen postings, which is what the hidden split is for.

## How each number is counted

A tag counts as answered only when it is well formed and its `evidence` is words found in the posting
(title, location or description; case and spacing ignored), or it is `not_stated` with `evidence: null`.
A missing, empty or unquoted answer, or a tagger that throws, is never right: it is wrong in the
"at least" numbers and counts as the bad case in the "at most" ones. A number with nothing to count
fails.

| Number                               | Target | Counted over                                                  |
| ------------------------------------ | ------ | ------------------------------------------------------------- |
| role: overall                        | >= 90% | every posting                                                 |
| role: each category                  | >= 80% | postings labelled that category; fewer than 5 is NOT JUDGED   |
| role: non-developer kept             | <= 2%  | `not_developer` postings given anything but `not_developer`   |
| level                                | >= 85% | every posting                                                 |
| level: senior or staff+ tagged entry | <= 3%  | senior and staff+ postings; no level counts as entry          |
| years: exact when stated             | >= 90% | postings whose label states years                             |
| years: made up                       | <= 0%  | postings whose label is `not_stated`                          |
| place (countries)                    | >= 90% | every posting; countries compared as a set                    |
| arrangement                          | >= 90% | every posting                                                 |
| skills: precision                    | >= 95% | every skill tagged (micro-averaged); an unquoted one is wrong |
| skills: recall                       | >= 85% | every labelled skill (micro-averaged)                         |

A category under 5 items is shown but not judged (one miss in 3 is noise); its postings still count in
"role: overall". Evals 2 and 3 count every posting, non-developer ones
included (the same set for every tagger eval).
