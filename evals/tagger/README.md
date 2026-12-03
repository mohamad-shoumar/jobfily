# Tagger evals (evals 1, 2, 3)

`tune.json` here holds the tune split: an array of `TaggerLabel` (`apps/api/src/evals/labels.ts`).
Two more splits are never in this repo, and are never read by whoever writes the tagger: the check
split, `$JOBFILY_HIDDEN_EVALS_DIR/tagger/check.json`, and the hidden split,
`$JOBFILY_HIDDEN_EVALS_DIR/tagger/hidden.json`.

```
pnpm eval tagger                        # score the code tagger, then the AI tagger, on tune.json
pnpm eval tagger --tagger code          # one tagger: code, ai (production) or ai-only
pnpm eval tagger --sample 30            # 30 items spread over the set (cheap iterations)
pnpm eval tagger --json results.json    # also write the numbers for CI
pnpm eval tagger --check                # measure a change on the check split (logged locally in evals/hidden-runs.log)
pnpm eval tagger --hidden               # judge on the hidden split (logged the same way)
```

Tune is for tuning. Check is a second outside set, used to measure a change between hidden runs.
Hidden is looked at rarely, once per frozen commit. A check or hidden run prints totals only (no
posting ids, no skill names) and appends one line naming its split to `evals/hidden-runs.log`;
`--check` and `--hidden` together are refused.

The taggers are registered in `apps/api/src/evals/registry.ts`. Exit code: 0 every judged target
met, 1 a target failed, 2 could not run (bad arguments, no labels, nothing registered, recorded
model replies missing). With two taggers, each table is printed as soon as it is scored, so the code
tagger's numbers are shown even when the AI tagger can't run.

## The AI tagger (ADR 012)

The catalog model is Claude Haiku, run through the Claude Code CLI
(`apps/api/src/modules/catalog/infrastructure/ai/claude-cli-tag-model.ts`). Each call is a fresh
`claude -p --model haiku` process with no tools, no MCP servers, no settings files, no skills and no
saved session, started from an argument list (no shell) in a new empty folder, with the instructions
as `--system-prompt` and the posting on stdin; it is stopped after 2 minutes or 1 MB of output. A
reply from any model but `claude-haiku-5-5` is refused. The adapter fills the `TagModel` port, so
another model can take its place.

| `--tagger` | What runs                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `code`     | the code rules alone (`tagPosting`)                                                                                           |
| `ai`       | production: code rules, then the title check or full read that routing asks for, model tags kept only when their quote passes |
| `ai-only`  | a full read of every posting, no title check, no code fallback: the model on its own                                          |

**Recorded replies.** The model is never called by default. Replies are read from
`replies/<PROMPT_VERSION>-<model>.jsonl` (one JSON line each: `hash`, `content` as the model sent
it, `usage` with the call's tokens and cost), keyed by a SHA-256 of the model name and the exact
prompt. A reply that is missing
stops the run with exit 2, so CI never calls a model and never scores a half-recorded run. Any
change to the prompt text misses every recorded reply: bump `PROMPT_VERSION` in
`apps/api/src/modules/catalog/application/ai-tagger/prompts.ts` and record again. Replies go
through the same zod parse and quote check as production; only the model call is replayed. The CLI
has no temperature setting, so recording the same prompts again gives slightly different replies
(a point or two on some numbers); compare prompt versions with that in mind.

**Recording** needs the Claude Code CLI on `PATH`, signed in. It calls the model only for replies
that are not recorded yet, eight at a time, appending each one as it arrives (a stopped run keeps
what it paid for):

```
pnpm eval tagger --tagger ai --record --sample 30 --max-usd 0.5
pnpm eval tagger --tagger ai --record --max-usd 1
pnpm eval tagger --tagger ai-only --record --max-usd 1
```

`--max-usd` (default 1) stops live calls once the cost the CLI reported for this run's calls
(`total_cost_usd`, the API list-price equivalent) reaches it; a reply with no cost figure, or a
failed model call, stops the run too. A check or hidden run reads and writes its replies in
`$JOBFILY_HIDDEN_EVALS_DIR/tagger/replies/`, never in the repo.

**Extra numbers for the AI tagger:**

| Number                                                           | Target   | Counted over                                                                                          |
| ---------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| developer jobs the model drops (final role not a developer role) | 0        | developer postings whose final role is `not_developer` or missing, on any path (listed by id on tune) |
| routing: developer jobs kept out of the full read                | reported | developer postings that stopped after the title check (listed by id on tune)                          |
| routing: non-developer jobs given a full read                    | reported | non-developer postings that got a full read                                                           |
| title check alone: developer jobs called not developer           | reported | the title check run on every posting; no valid answer counts as kept out                              |
| title check alone: non-developer jobs sent on to a full read     | reported | the same, for non-developer postings                                                                  |
| fallbacks to code tags                                           | reported | postings where the model gave nothing usable                                                          |
| eval 12: stored tags failing the quote check                     | <= 0%    | every stored tag (five fields and each skill)                                                         |

Then tokens per posting and cost per 1,000 postings for each routing path, summed from the cost the
CLI reported for each recorded call: the API list-price equivalent, prompt-cache reads and writes
included, so it depends on how warm the cache was while recording. The prompts were written against
the tune split only; numbers on tune may not hold on unseen postings, which is what the hidden split
is for.

### Prompt versions

Each version has its own replies file. Every change was made from a category of errors on the tune
split, so the tune numbers of later versions are optimistic.

| Version | Change                                                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1      | first version, a short form of `evals/LABELLING.md`                                                                                                                                      |
| v2      | arrangement: in-person work implied by the duties (hospital, store, shop floor) is onsite; office perks, relocation and a bare list of cities say nothing; under 5 office days is hybrid |
| v3      | years: years under a "Desired" heading, softened by "typically acquired through", or one way in next to a way with no years (a PhD, a vocational degree) are not required                |

### Results on tune (prompt v3, the first 248 tune postings)

| Number                                | code  | ai     | ai-only |
| ------------------------------------- | ----- | ------ | ------- |
| role: overall                         | 98.0% | 93.5%  | 92.3%   |
| role: non-developer kept (<= 2%)      | 0/62  | 2/62   | 5/62    |
| level                                 | 99.2% | 94.0%  | 94.0%   |
| years: exact when stated              | 98.0% | 98.0%  | 98.6%   |
| years: made up (<= 0%)                | 0/101 | 0/101  | 0/101   |
| place (countries)                     | 96.4% | 94.8%  | 93.1%   |
| arrangement (>= 90%)                  | 92.3% | 89.5%  | 93.5%   |
| skills: precision                     | 95.0% | 96.5%  | 96.5%   |
| skills: recall                        | 98.4% | 95.6%  | 95.6%   |
| developer jobs the model drops        | -     | 0/186  | 0/186   |
| eval 12: tags failing the quote check | -     | 0/2742 | 0/2742  |
| cost per 1,000 postings (API list)    | -     | $0.97  | $1.08   |

The code rules were also written against this split, which is why they lead here; the hidden split
decides between them.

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
