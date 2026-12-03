import { describe, expect, it } from 'vitest';
import { DedupLabelFile, type DedupPairLabel } from './labels.js';
import { scoreDedup, type DedupCase } from './score-dedup.js';
import { pair, readRepoFile } from './test-labels.js';

const right = (l: DedupPairLabel): DedupCase => ({ label: l, answer: l.sameOpening });
const merged = (l: DedupPairLabel): DedupCase => ({ label: l, answer: true });
const split = (l: DedupPairLabel): DedupCase => ({ label: l, answer: false });

function score(cases: DedupCase[]) {
  const [wrongMerges, missed] = scoreDedup(cases);
  return { wrongMerges: wrongMerges!, missed: missed! };
}

/** 50 pairs of the same opening and 50 of different ones. */
const hundred = () => [
  ...Array.from({ length: 50 }, () => pair(true)),
  ...Array.from({ length: 50 }, () => pair(false)),
];

describe('eval 5, same job on two boards', () => {
  it('answers that match the labels pass both targets, reported per 100 pairs', () => {
    const { wrongMerges, missed } = score(hundred().map(right));
    expect(wrongMerges).toMatchObject({
      name: 'dedup: wrong merges',
      hits: 0,
      total: 100,
      unit: 'per 100 pairs',
      target: { op: '<=', percent: 1 },
      status: 'PASS',
    });
    expect(missed).toMatchObject({
      name: 'dedup: missed duplicates',
      hits: 0,
      total: 100,
      unit: 'per 100 pairs',
      target: { op: '<=', percent: 5 },
      status: 'PASS',
    });
  });

  it('one wrong merge in 100 pairs passes, two fail', () => {
    const run = (wrong: number) => {
      let left = wrong;
      return score(hundred().map((l) => (!l.sameOpening && left-- > 0 ? merged(l) : right(l))))
        .wrongMerges;
    };
    expect([run(1).hits, run(1).status]).toEqual([1, 'PASS']);
    expect([run(2).hits, run(2).status]).toEqual([2, 'FAIL']);
  });

  it('five missed duplicates in 100 pairs pass, six fail', () => {
    const run = (wrong: number) => {
      let left = wrong;
      return score(hundred().map((l) => (l.sameOpening && left-- > 0 ? split(l) : right(l))))
        .missed;
    };
    expect([run(5).hits, run(5).status]).toEqual([5, 'PASS']);
    expect([run(6).hits, run(6).status]).toEqual([6, 'FAIL']);
  });

  it('a wrong merge is not a miss and a miss is not a wrong merge', () => {
    const { wrongMerges, missed } = score([
      merged(pair(false)),
      split(pair(true)),
      right(pair(true)),
    ]);
    expect([wrongMerges.hits, missed.hits]).toEqual([1, 1]);
  });

  it('an answer that is not true or false (a throw is undefined) is a miss on the same opening', () => {
    for (const answer of [undefined, null, 'true', 1, 0, '', {}]) {
      const { missed, wrongMerges } = score([{ label: pair(true), answer }]);
      expect([missed.hits, wrongMerges.hits]).toEqual([1, 0]);
    }
  });

  it('an answer that is not true or false is a wrong merge on different openings', () => {
    for (const answer of [undefined, null, 'false', 0, 1, '', {}]) {
      const { missed, wrongMerges } = score([{ label: pair(false), answer }]);
      expect([missed.hits, wrongMerges.hits]).toEqual([0, 1]);
    }
  });

  it('with no pairs there is nothing to judge, so both fail', () => {
    const { wrongMerges, missed } = score([]);
    expect([wrongMerges.status, missed.status]).toEqual(['FAIL', 'FAIL']);
  });
});

describe('the dedup tune pairs themselves', () => {
  const tune = DedupLabelFile.parse(JSON.parse(readRepoFile('evals/dedup/tune.json')));
  it('a rule that never merges fails on missed duplicates', () => {
    // Both numbers are per 100 pairs over every pair, so this holds only while more than 5 in 100
    // tune pairs are the same opening (19 of 108 today).
    const { wrongMerges, missed } = score(tune.map((l) => ({ label: l, answer: false })));
    expect(wrongMerges.status).toBe('PASS');
    expect(missed.status).toBe('FAIL');
  });

  it('a rule that merges everything fails on wrong merges', () => {
    const { wrongMerges } = score(tune.map((l) => ({ label: l, answer: true })));
    expect(wrongMerges.status).toBe('FAIL');
  });
});
