import type { DedupPairLabel } from './labels.js';
import { atMost, judge, type Metric } from './score-metric.js';

/** One labelled pair and the pair rule's answer for it (undefined when it threw). */
export interface DedupCase {
  label: DedupPairLabel;
  answer: unknown;
}

/**
 * Eval 5, as rates per 100 pairs over every pair in the set (the tune and hidden splits are not 100
 * pairs each). Wrong merges (<= 1 per 100): different openings not answered `false`. Missed
 * duplicates (<= 5 per 100): the same opening not answered `true`. Any other answer (a throw is
 * undefined) is never right: it counts as a wrong merge on two openings and a miss on one.
 */
export function scoreDedup(cases: DedupCase[]): Metric[] {
  let wrongMerges = 0;
  let missed = 0;
  for (const { label, answer } of cases) {
    if (label.sameOpening && answer !== true) missed += 1;
    if (!label.sameOpening && answer !== false) wrongMerges += 1;
  }
  const unit = 'per 100 pairs' as const;
  return [
    judge('dedup: wrong merges', wrongMerges, cases.length, atMost(1), { unit }),
    judge('dedup: missed duplicates', missed, cases.length, atMost(5), { unit }),
  ];
}
