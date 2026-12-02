import { describe, expect, it } from 'vitest';
import { atLeast, atMost, failed, judge } from './score-metric.js';

describe('judge: a number against its target', () => {
  it('passes exactly at an "at least" target and fails one item below it', () => {
    expect(judge('x', 90, 100, atLeast(90)).status).toBe('PASS');
    expect(judge('x', 89, 100, atLeast(90)).status).toBe('FAIL');
  });

  it('passes exactly at an "at most" target and fails one item above it', () => {
    expect(judge('x', 2, 100, atMost(2)).status).toBe('PASS');
    expect(judge('x', 3, 100, atMost(2)).status).toBe('FAIL');
  });

  it('compares in whole numbers, so 9 of 10 meets 90% (0.9 * 100 is not 90 in floating point)', () => {
    expect(judge('x', 9, 10, atLeast(90)).status).toBe('PASS');
    expect(judge('x', 17, 20, atLeast(85)).status).toBe('PASS');
  });

  it('a zero target passes only at zero', () => {
    expect(judge('x', 0, 7, atMost(0)).status).toBe('PASS');
    expect(judge('x', 1, 7, atMost(0)).status).toBe('FAIL');
  });

  it('never passes with nothing to count, even an "at most" target that 0 of 0 would meet', () => {
    const none = judge('x', 0, 0, atMost(2));
    expect(none.status).toBe('FAIL');
    expect(none.note).toBe('no items to score');
    expect(judge('x', 0, 0, atLeast(90)).status).toBe('FAIL');
  });

  it('does not judge a group below its minimum size, and says why', () => {
    const small = judge('x', 0, 4, atLeast(80), { minItems: 5 });
    expect(small.status).toBe('NOT JUDGED');
    expect(small.note).toBe('fewer than 5 items');
    expect(judge('x', 0, 0, atLeast(80), { minItems: 5 }).status).toBe('NOT JUDGED');
  });

  it('judges a group that reaches its minimum size', () => {
    expect(judge('x', 3, 5, atLeast(80), { minItems: 5 }).status).toBe('FAIL');
    expect(judge('x', 4, 5, atLeast(80), { minItems: 5 }).status).toBe('PASS');
  });

  it('keeps the counts, target and unit for the report', () => {
    expect(judge('years', 3, 4, atLeast(90), { unit: 'per 100 pairs' })).toEqual({
      name: 'years',
      hits: 3,
      total: 4,
      target: { op: '>=', percent: 90 },
      unit: 'per 100 pairs',
      status: 'FAIL',
      note: null,
    });
    expect(judge('years', 3, 4, atMost(90)).unit).toBe('%');
  });

  it('a run fails when any metric fails, never on a group that was not judged', () => {
    const pass = judge('a', 9, 10, atLeast(90));
    const small = judge('b', 0, 1, atLeast(80), { minItems: 5 });
    expect(failed([pass, small])).toBe(false);
    expect(failed([pass, small, judge('c', 0, 10, atLeast(90))])).toBe(true);
    expect(failed([])).toBe(true);
  });
});
