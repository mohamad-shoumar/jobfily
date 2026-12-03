# Dedup eval (eval 5, data rule 2)

`tune.json` here holds the tune split of the 100 labelled pairs: an array of `DedupPairLabel`
(`apps/api/src/evals/labels.ts`), two postings that look alike and whether they are the same opening.
The hidden split is `$JOBFILY_HIDDEN_EVALS_DIR/dedup/hidden.json`, outside the repo.

```
pnpm eval dedup                        # score the registered pair rule on tune.json
pnpm eval dedup --json results.json    # also write the numbers for CI
pnpm eval dedup --hidden               # judge on the hidden split (logged locally in evals/hidden-runs.log)
```

## What is scored

The pair rule the attach step runs (ADR 013), registered as `sameOpening` in
`apps/api/src/evals/registry.ts`: each posting of a pair gets its print exactly as attach stores it
(`openingPrint` in `apps/api/src/modules/catalog/domain/dedup/same-opening.ts`: its dedup key, a
512-hash sketch of its text, its requisition numbers), and `sameOpening` answers `true` (one opening)
or `false` (two). Eval postings carry the board slug, not a company name, so the slug stands in for
the company, and `ats/slug` names the board. Until a pair function is registered the runner stops
with "no dedup pair function registered yet".

## How each number is counted

Both numbers are per 100 pairs, over every pair in the file (a split is not 100 pairs).

| Number            | Target       | A pair counts when                                 |
| ----------------- | ------------ | -------------------------------------------------- |
| wrong merges      | <= 1 per 100 | labelled different, but not answered `false`       |
| missed duplicates | <= 5 per 100 | labelled the same opening, but not answered `true` |

Any answer other than `true` or `false`, or a pair function that throws, is never right: it counts as
a wrong merge on two openings and as a miss on one. A wrong merge hides a job, which is why its limit
is the tighter one.

## Results on tune (108 pairs)

| Rule                                | Wrong merges  | Missed duplicates |
| ----------------------------------- | ------------- | ----------------- |
| dedup key equality (before ADR 013) | 9 (8.3 / 100) | 7 (6.5 / 100)     |
| pair rule: key + text + requisition | 1 (0.9 / 100) | 5 (4.6 / 100)     |

The one wrong merge left is Kalshi's two "Software Engineer, Growth" openings on its Greenhouse and
Ashby boards, which share as much text as its true cross-board pairs. The five misses are one opening
listed once per city or region (Interstates, Didero, Linear, Socure) and one title reworded between
boards (Kalshi's "Trading Systems Engineer"): two keys and no requisition number. The thresholds and
their margins are in ADR 013.
