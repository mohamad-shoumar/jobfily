import { describe, expect, it } from 'vitest';
import { TaggerLabel } from './labels.js';

const input = {
  ats: 'greenhouse',
  board: 'acme',
  externalId: '1',
  url: 'https://boards.greenhouse.io/acme/jobs/1',
  title: 'Backend Engineer',
  locationText: 'London, UK',
  descriptionText: 'We use Go and PostgreSQL.',
} as const;
const label = {
  id: 'greenhouse:acme:1',
  input,
  role: { value: 'backend', evidence: 'Backend Engineer' },
  level: { value: 'not_stated', evidence: null },
  yearsMin: { value: 'not_stated', evidence: null },
  arrangement: { value: 'not_stated', evidence: null },
  countries: { value: ['GB'], evidence: 'London, UK' },
  skills: [{ name: 'go', evidence: 'Go' }],
};

describe('TaggerLabel', () => {
  it('accepts a label whose every stated tag quotes its words', () => {
    expect(TaggerLabel.safeParse(label).success).toBe(true);
  });

  it('refuses a stated tag with no quoted evidence', () => {
    expect(
      TaggerLabel.safeParse({ ...label, level: { value: 'senior', evidence: null } }).success,
    ).toBe(false);
  });

  it('refuses evidence on a not_stated tag (a guess dressed as a fact)', () => {
    expect(
      TaggerLabel.safeParse({ ...label, level: { value: 'not_stated', evidence: 'Senior' } })
        .success,
    ).toBe(false);
  });

  it('refuses a role outside the 14 categories', () => {
    expect(
      TaggerLabel.safeParse({ ...label, role: { value: 'wizard', evidence: 'x' } }).success,
    ).toBe(false);
  });
});
