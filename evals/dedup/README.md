# Dedup eval (eval 5, data rule 2)

`tune.json` here holds the tune split of the labelled pairs (258 since the second batch): an array of `DedupPairLabel`
(`apps/api/src/evals/labels.ts`), two postings that look alike and whether they are the same opening.
The check and hidden splits are `check.json` and `hidden.json` in `$JOBFILY_HIDDEN_EVALS_DIR/dedup/`,
outside the repo.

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

## Results on the first tune set (108 pairs)

| Rule                                | Wrong merges  | Missed duplicates |
| ----------------------------------- | ------------- | ----------------- |
| dedup key equality (before ADR 013) | 9 (8.3 / 100) | 7 (6.5 / 100)     |
| pair rule: key + text + requisition | 1 (0.9 / 100) | 5 (4.6 / 100)     |

The one wrong merge left is Kalshi's two "Software Engineer, Growth" openings on its Greenhouse and
Ashby boards, which share as much text as its true cross-board pairs. The five misses are one opening
listed once per city or region (Interstates, Didero, Linear, Socure) and one title reworded between
boards (Kalshi's "Trading Systems Engineer"): two keys and no requisition number. The thresholds and
their margins are in ADR 013.

## The second batch (246 pairs)

The first set had few pairs of one title listed in several places, the kind the rule misses most. A
second batch was drawn from the same raw postings (2026-11-28), leaving out every posting and company
already in a split:

- **Tune, 150 pairs**: 120 pairs of one company's same title in two different places (picked by that
  rule alone, with no text-similarity filter, so two real openings come in at their natural rate), and
  30 more in the first set's mix. 24 are one opening, 126 are two.
- **Check, 96 pairs**: the first set's mix (same title, similar title, the same company on two job
  sites), from companies in no other split. 11 are one opening, 85 are two.

Two models labelled every pair alone by decision 14 in [`../LABELLING.md`](../LABELLING.md) and agreed on
236 of 247 (95.5%). A third pass settled the other 10 by quoting the postings, and one pair whose
posting was an unfilled template was dropped. Three check pairs join two companies that share a board
name on two job sites: two openings, kept as a trap.

## Results on tune (258 pairs)

| Rule                                                         | Wrong merges  | Missed duplicates |
| ------------------------------------------------------------ | ------------- | ----------------- |
| pair rule: key + text + requisition                          | 1 (0.4 / 100) | 19 (7.4 / 100)    |
| + places the text ties, two requisition formats (ADR 013, 9) | 1 (0.4 / 100) | 11 (4.3 / 100)    |

By kind of pair (two job sites when the ATSs differ, else by the cleaned titles and places):

| Kind of pair           | Pairs (one / two openings) | Wrong merges before / after | Missed before / after |
| ---------------------- | -------------------------- | --------------------------- | --------------------- |
| same title, same place | 15 (4 / 11)                | 0 / 0                       | 0 / 0                 |
| same title, two places | 167 (25 / 142)             | 0 / 0                       | 15 / 7                |
| similar title          | 50 (2 / 48)                | 0 / 0                       | 1 / 1                 |
| two job sites          | 26 (12 / 14)               | 1 / 1                       | 3 / 3                 |

The eight duplicates found are one title in places the text names as alternatives (Interstates,
SentinelLabs, New Leaf Energy, OpenAI, Cin7), a location list naming the other posting's place
(LS3P), and two requisition formats ("Job ID: TW9319", Twitch; "(#21013-18-1)", Encora). The 11 left,
and what the rule cannot see in each, are listed in ADR 013, item 10; most need a region to cover a
place (decision 14 (b)), which the rule does not read. The 108-pair table above is the first set
alone.

## Results on check (96 pairs)

Run once on the rule above (places the text ties, two requisition formats): 0 wrong merges (target
<= 1 / 100, pass) and 8 missed duplicates (8.3 / 100; target <= 5 / 100, **fail**), down from 10 with
the rule before. The target is not met on postings the rule was not tuned on.
