import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DedupLabelFile, type DedupPairLabel } from './labels.js';
import { scoreDedup, type DedupCase } from './score-dedup.js';
import { pair } from './test-labels.js';

const right = (l: DedupPairLabel): DedupCase => ({
  label: l,
  keyA: `acme|backend engineer|london|${l.id}`,
  keyB: l.sameOpening
    ? `acme|backend engineer|london|${l.id}`
    : `acme|backend engineer|berlin|${l.id}`,
});
const merged = (l: DedupPairLabel): DedupCase => ({ label: l, keyA: 'k', keyB: 'k' });
const split = (l: DedupPairLabel): DedupCase => ({ label: l, keyA: 'k1', keyB: 'k2' });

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
  it('keys that match the labels pass both targets, reported per 100 pairs', () => {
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

  it('two empty keys on the same opening are a miss, never a right merge', () => {
    for (const key of ['', '   ', undefined, null, 7, {}]) {
      const { missed } = score([{ label: pair(true), keyA: key, keyB: key }]);
      expect(missed.hits).toBe(1);
    }
  });

  it('an empty key on either side of different openings counts as a wrong merge', () => {
    for (const [keyA, keyB] of [
      ['', 'k2'],
      ['k1', ''],
      [undefined, 'k2'],
      ['k1', '  '],
      [null, null],
    ]) {
      const { wrongMerges } = score([{ label: pair(false), keyA, keyB }]);
      expect(wrongMerges.hits).toBe(1);
    }
  });

  it('with no pairs there is nothing to judge, so both fail', () => {
    const { wrongMerges, missed } = score([]);
    expect([wrongMerges.status, missed.status]).toEqual(['FAIL', 'FAIL']);
  });
});

describe('the dedup tune pairs themselves', () => {
  const tune = DedupLabelFile.parse(
    JSON.parse(readFileSync(new URL('../../../../evals/dedup/tune.json', import.meta.url), 'utf8')),
  );
  const own = (p: DedupPairLabel['a']) => `${p.ats}:${p.board}:${p.externalId}`;

  it('a key that never merges (each posting its own id) fails on missed duplicates', () => {
    // Both numbers are per 100 pairs over every pair, so this holds only while more than 5 in 100
    // tune pairs are the same opening (19 of 108 today).
    const { wrongMerges, missed } = score(
      tune.map((l) => ({ label: l, keyA: own(l.a), keyB: own(l.b) })),
    );
    expect(wrongMerges.status).toBe('PASS');
    expect(missed.status).toBe('FAIL');
  });

  it('a key that merges everything fails on wrong merges', () => {
    const { wrongMerges } = score(tune.map((l) => ({ label: l, keyA: 'job', keyB: 'job' })));
    expect(wrongMerges.status).toBe('FAIL');
  });
});
