# Tagger evals (evals 1, 2, 3)

`tune.json` here holds the tune split of the 300 labelled postings: an array of `TaggerLabel`
(`apps/api/src/evals/labels.ts`). The hidden split is never in this repo: it is
`$JOBFILY_HIDDEN_EVALS_DIR/tagger/hidden.json`, and is never read by whoever writes the tagger.

```
pnpm eval tagger                        # score the registered tagger on tune.json
pnpm eval tagger --json results.json    # also write the numbers for CI
pnpm eval tagger --hidden               # judge on the hidden split (logged locally in evals/hidden-runs.log)
```

The tagger is registered in `apps/api/src/evals/registry.ts`; until then the runner stops with
"no tagger registered yet". Exit code: 0 every judged target met, 1 a target failed, 2 could not run.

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
