import { questionKey } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { answerOfCategory } from './reuse-by-category.js';
import type { KnownCategory } from './stored-category.js';

// Made-up saved answers; the question wordings are real ones of the saved forms.
const TODAY = new Date('2026-12-21T10:00:00Z');
const LEAVING = 'Why are you looking to leave your current job?';
const saved = (
  question: string,
  answer: string,
  updatedAt = '2026-12-01T00:00:00Z',
  company?: string,
) => ({
  question,
  answer,
  updatedAt: new Date(updatedAt),
  source: company ? { jobId: '9', company } : null,
});
const known = (entries: [string, KnownCategory][]) =>
  new Map(entries.map(([question, c]) => [questionKey(question), c]));
const why = { category: 'why_leaving', subject: null, confident: true };

describe("the user's saved answer for a question's category", () => {
  it('a reuse category gets the one answer saved for it in other words', () => {
    expect(
      answerOfCategory(
        why,
        [saved(LEAVING, 'A smaller team.')],
        known([[LEAVING, why]]),
        'Acme',
        TODAY,
      ),
    ).toBe('A smaller team.');
  });

  it('none for a profile or never category, or one the table is unsure of', () => {
    const visa = { category: 'visa_sponsorship', subject: null, confident: true };
    const q = 'Do you need a visa?';
    expect(answerOfCategory(visa, [saved(q, 'No')], known([[q, visa]]), 'Acme', TODAY)).toBeNull();
    const unsure = { ...why, confident: false };
    expect(
      answerOfCategory(
        unsure,
        [saved(LEAVING, 'A smaller team.')],
        known([[LEAVING, why]]),
        'Acme',
        TODAY,
      ),
    ).toBeNull();
  });

  it('none when two answers differ, or the answer names a company, or years have grown old', () => {
    const other = 'Why did you leave your last job?';
    const both = known([
      [LEAVING, why],
      [other, why],
    ]);
    expect(
      answerOfCategory(why, [saved(LEAVING, 'One.'), saved(other, 'Two.')], both, 'Acme', TODAY),
    ).toBeNull();
    expect(
      answerOfCategory(
        why,
        [saved(LEAVING, 'Acme is great.')],
        known([[LEAVING, why]]),
        'Acme',
        TODAY,
      ),
    ).toBeNull();
    expect(
      answerOfCategory(
        why,
        [saved(LEAVING, 'Example Labs grew too big.', undefined, 'Example Labs')],
        known([[LEAVING, why]]),
        'Acme',
        TODAY,
      ),
    ).toBeNull();
    const years = { category: 'years_experience', subject: 'go', confident: true };
    const q = 'Years of experience with Go';
    expect(
      answerOfCategory(
        years,
        [saved(q, '5', '2026-03-01T00:00:00Z')],
        known([[q, years]]),
        'Acme',
        TODAY,
      ),
    ).toBeNull();
    expect(answerOfCategory(years, [saved(q, '5')], known([[q, years]]), 'Acme', TODAY)).toBe('5');
    const python = { ...years, subject: 'python' };
    expect(
      answerOfCategory(python, [saved(q, '5')], known([[q, years]]), 'Acme', TODAY),
    ).toBeNull();
  });
});
