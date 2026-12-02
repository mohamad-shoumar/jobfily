# Dedup eval (eval 5, data rule 2)

`tune.json` here holds the tune split of the 100 labelled pairs: an array of `DedupPairLabel`
(`apps/api/src/evals/labels.ts`), two postings that look alike and whether they are the same opening.
The hidden split is `$JOBFILY_HIDDEN_EVALS_DIR/dedup/hidden.json`, outside the repo.

```
pnpm eval dedup                        # score the registered dedup key on tune.json
pnpm eval dedup --json results.json    # also write the numbers for CI
pnpm eval dedup --hidden               # judge on the hidden split (logged locally in evals/hidden-runs.log)
```

The dedup key function is registered in `apps/api/src/evals/registry.ts`; until then the runner stops
with "no dedup key registered yet".

## How each number is counted

Both numbers are per 100 pairs, over every pair in the file (a split is not 100 pairs).

| Number            | Target       | A pair counts when                                   |
| ----------------- | ------------ | ---------------------------------------------------- |
| wrong merges      | <= 1 per 100 | labelled different, but not given two different keys |
| missed duplicates | <= 5 per 100 | labelled the same opening, but not given one key     |

An empty, blank or non-string key, or a key function that throws, is never right: two empty keys are
not a merge, and one empty key is not a split. A wrong merge hides a job, which is why its limit is
the tighter one.
