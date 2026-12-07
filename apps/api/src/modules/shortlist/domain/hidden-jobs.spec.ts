import { describe, expect, it } from 'vitest';
import { jobIdOf } from './hidden-jobs.js';

describe('"not for me"', () => {
  it('a job id is a positive bigint written in digits', () => {
    expect(jobIdOf('1')).toBe('1');
    expect(jobIdOf('42')).toBe('42');
    expect(jobIdOf('9223372036854775807')).toBe('9223372036854775807');
  });

  it('anything else is no job: zero, a sign, a leading zero, letters, a fraction or past the bigint range', () => {
    for (const text of [
      '',
      '0',
      '-1',
      '+1',
      '01',
      '1a',
      'abc',
      '1.5',
      ' 1',
      '1 ',
      '9223372036854775808',
      '99999999999999999999',
    ]) {
      expect(jobIdOf(text), JSON.stringify(text)).toBeNull();
    }
  });
});
