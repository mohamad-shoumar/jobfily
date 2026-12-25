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
as `--system-prompt` and the posting on stdin; it is stopped after 2 minutes or 1 MB of output.
`FORCE_PROMPT_CACHING_5M=1` keeps its prompt-cache writes at the 5-minute price. A
reply from any model but `claude-haiku-5-5` is refused. The adapter fills the `TagModel` port, so
another model can take its place.

| `--tagger` | What runs                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `code`     | the code rules alone (`tagPosting`)                                                                                           |
| `ai`       | production: code rules, then the title check or full read that routing asks for, model tags kept only when their quote passes |
| `ai-only`  | a full read of every posting, no title check, no code fallback: the model on its own                                          |

**How model and code tags are merged** (`domain/tagger/merge-tags.ts`, ADR 012): field by field, the
model's tag is kept when its quote passes the quote check; else the code tag, when it passes the same
check; else not stated. One exception: for arrangement and countries, a model's `not_stated` gives way
to a code tag that passes the check, because the model sometimes stays silent where the posting does
say ("We operate a hybrid working model", a bare "San Francisco"). Counted on tune, where the model
said `not_stated` and the code tag differed: arrangement 9 fixed and 1 broken with the v3 replies, 1
and 1 with v4, 3 and 1 with v5; countries 9 and 1 with v3, 27 and 1 with v4. Years are left out
because the same rule broke 1 of 3 (`ai`) and 2 of 4 (`ai-only`) on the newest 150 with the v3
replies, and a made-up year has a target of zero; level follows years. `ai-only` has no code tags,
so the rule never applies there.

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
split, so the tune numbers of later versions are optimistic. A version's replies replay only with its
exact prompt text: v3 at commit `43ae490` (v1 and v2 at the commits that recorded them), v5 at
`df66259`.

| Version | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1      | first version, a short form of `evals/LABELLING.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| v2      | arrangement: in-person work implied by the duties (hospital, store, shop floor) is onsite; office perks, relocation and a bare list of cities say nothing; under 5 office days is hybrid                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| v3      | years: years under a "Desired" heading, softened by "typically acquired through", or one way in next to a way with no years (a PhD, a vocational degree) are not required                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| v4      | role: the value is one of the listed tokens (v3 sometimes answered `forward_deployed_engineer` or `analytics_engineer`), every role says what it covers (mobile had no description), an in-house architect is a developer job; arrangement: a choice that includes remote stays remote next to office or hybrid words, client-site days below 5 are hybrid, an office or HQ named as the location is onsite, a benefits line that names the arrangement counts; years: "ideal candidate" (decision 16); skills: registry protocols and methods (decision 17); title check: data analysts, FPGA/HDL engineers and architects are "unsure" |
| v5      | tried and reverted: repairs of v4's side effects (years under "good fit if" headings, bare cities, managers of non-software engineers). It won back the years but lost more in level and arrangement and brought back two `ai-only` drops (an off-list role value, a reply that was not valid JSON)                                                                                                                                                                                                                                                                                                                                      |

### Results on tune (prompt v4, with the arrangement and countries fallbacks)

The first 248 tune postings (old) and the newest 150 (new) are shown apart: the prompts up to v3 and
the code rules were written against the old 248 only. The v4 prompt and both fallbacks were then
written after reading the errors on all 398, so the new 150 are no longer unseen either; the check
and hidden splits decide.

| Number                                | code old | code new | ai old | ai new | ai-only old | ai-only new |
| ------------------------------------- | -------- | -------- | ------ | ------ | ----------- | ----------- |
| role: overall                         | 98.0%    | 78.0%    | 92.7%  | 89.3%  | 91.5%       | 89.3%       |
| role: non-developer kept (<= 2%)      | 0/62     | 5/24     | 4/62   | 6/24   | 7/62        | 6/24        |
| level                                 | 99.2%    | 90.7%    | 90.7%  | 92.0%  | 89.5%       | 92.0%       |
| years: exact when stated              | 97.9%    | 88.8%    | 94.5%  | 95.9%  | 93.8%       | 96.9%       |
| years: made up (<= 0%)                | 1/102    | 4/52     | 0/102  | 1/52   | 0/102       | 1/52        |
| place (countries)                     | 96.4%    | 92.7%    | 97.2%  | 98.0%  | 90.3%       | 89.3%       |
| arrangement (>= 90%)                  | 92.7%    | 73.3%    | 91.9%  | 86.7%  | 96.0%       | 89.3%       |
| skills: precision                     | 96.2%    | 96.4%    | 98.3%  | 98.1%  | 98.3%       | 98.2%       |
| skills: recall                        | 97.6%    | 96.2%    | 93.5%  | 94.4%  | 93.5%       | 94.4%       |
| developer jobs the model drops        | -        | -        | 0/186  | 0/126  | 0/186       | 0/126       |
| eval 12: tags failing the quote check | -        | -        | 0/2713 | 0/1741 | 0/2713      | 0/1740      |

Cost per 1,000 postings (API list price, all 398): `ai` $1.05, `ai-only` $1.09; by path, a full read
$1.12 and a title check alone $0.23. The replies were recorded with 1-hour cache writes; at the
5-minute price production now pays, the same tokens cost $0.87 for `ai`, $0.93 for a full read and
$0.16 for a title check.

### Where the tokens go

One full read with prompt v4, averaged over the 398 tune postings, at API list price ($0.10 per
million tokens in, $0.50 out; a cache read costs a tenth, a 1-hour write double, a 5-minute write
1.25 times). The CLI adds a few hundred tokens of its own to each call, counted in the first two rows.

| Part         | Tokens | $ per 1,000, 1-hour writes | $ per 1,000, 5-minute writes |
| ------------ | ------ | -------------------------- | ---------------------------- |
| instructions | 3,976  | 0.04 (cache read)          | 0.04                         |
| posting text | 2,427  | 0.49 (cache write)         | 0.30                         |
| reply        | 1,126  | 0.56                       | 0.56                         |
| together     | 7,529  | 1.09                       | 0.91                         |

So shorter instructions save next to nothing. The CLI writes every prompt to the cache, the posting
too, though a posting is read once: the 5-minute price (2026-12-11) takes 17% off a full read and
changes no reply. About three quarters of the reply's tokens are the model's thinking; the JSON
itself is short (some 560 characters).

Less thinking was tried on the same v4 text with the CLI's `--effort` (2026-12-11), and left out:

| On tune, `ai`                         | v4 (default effort) | `--effort low` | `--effort medium` |
| ------------------------------------- | ------------------- | -------------- | ----------------- |
| role: overall                         | 91.5%               | 83.4%          | 91.0%             |
| role: non-developer kept (<= 2%)      | 10/86               | 17/86          | 10/86             |
| level                                 | 91.2%               | 77.1%          | 86.9%             |
| years: exact when stated              | 95.1%               | 95.1%          | 95.5%             |
| years: made up (<= 0%)                | 1/154               | 6/154          | 4/154             |
| place (countries)                     | 97.5%               | 97.0%          | 98.2%             |
| arrangement (>= 90%)                  | 89.9%               | 84.4%          | 90.7%             |
| skills: precision                     | 98.2%               | 98.2%          | 97.9%             |
| skills: recall                        | 93.9%               | 87.7%          | 94.1%             |
| developer jobs the model drops        | 0/312               | 1/312          | 0/312             |
| reply tokens, full read               | 1,179               | 565            | 1,156             |
| $ per 1,000 postings, 5-minute writes | 0.87                | 0.59           | 0.84              |

Low effort is a third cheaper and clearly worse. Medium saves almost nothing and is worse on level
and made-up years.

Before (prompt v3, no fallbacks), on the same split: `ai` arrangement 89.9% old and 81.3% new, place
94.8% and 96.7%, non-developer kept 2/62 and 5/24, and 3 developer jobs dropped on the new 150
(`ai-only`: 4). The arrangement fallback alone, on the v3 replies, took `ai` arrangement to 92.3% old
and 82.7% new.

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
