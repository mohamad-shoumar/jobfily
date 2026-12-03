import { describe, expect, it } from 'vitest';
import { describeReason, describeNotStated } from './describe';

describe('how a job explains itself', () => {
  it('a reason names the filter, the value and the words of the posting', () => {
    expect(describeReason({ filter: 'level', tag: 'level', value: 'entry', quote: 'Junior' })).toBe(
      'level: entry, "Junior"',
    );
  });

  it('a level met through the years says so', () => {
    expect(
      describeReason({ filter: 'level', tag: 'years', value: 'senior', quote: '5+ years' }),
    ).toBe('level: senior (from years), "5+ years"');
  });

  it('a reason with no quote shows no quote marks', () => {
    expect(
      describeReason({ filter: 'posted', tag: 'listed', value: '2026-11-30', quote: null }),
    ).toBe('listed: 2026-11-30');
  });

  it('names the fields that are not stated, or nothing', () => {
    expect(describeNotStated(['level', 'years'])).toBe('Not stated: level, years');
    expect(describeNotStated([])).toBe('');
  });
});
