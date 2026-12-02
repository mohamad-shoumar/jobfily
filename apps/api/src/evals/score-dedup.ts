import type { DedupPairLabel } from './labels.js';
import { atMost, judge, type Metric } from './score-metric.js';

/** One labelled pair and the keys the code gave its two postings (undefined when it threw). */
export interface DedupCase {
  label: DedupPairLabel;
  keyA: unknown;
  keyB: unknown;
}

const validKey = (key: unknown): key is string => typeof key === 'string' && key.trim() !== '';

/**
 * Eval 5, as rates per 100 pairs over every pair in the set (the tune and hidden splits are not 100
 * pairs each). Wrong merges (<= 1 per 100): different openings that were not given two different valid
 * keys. Missed duplicates (<= 5 per 100): the same opening not given one valid key. An empty, blank or
 * non-string key is never right: two empty keys are not a merge, and one empty key is not a split.
 */
export function scoreDedup(cases: DedupCase[]): Metric[] {
  let wrongMerges = 0;
  let missed = 0;
  for (const { label, keyA, keyB } of cases) {
    const valid = validKey(keyA) && validKey(keyB);
    if (label.sameOpening && !(valid && keyA === keyB)) missed += 1;
    if (!label.sameOpening && !(valid && keyA !== keyB)) wrongMerges += 1;
  }
  const unit = 'per 100 pairs' as const;
  return [
    judge('dedup: wrong merges', wrongMerges, cases.length, atMost(1), { unit }),
    judge('dedup: missed duplicates', missed, cases.length, atMost(5), { unit }),
  ];
}
