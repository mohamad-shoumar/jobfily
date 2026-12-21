import { questionKey } from '@jobfily/shared';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fixtureQuestions } from './fixture-questions.js';

const root = fileURLToPath(new URL('../../../../../../', import.meta.url));

describe('the questions of the real forms saved in the repo', () => {
  const questions = fixtureQuestions(root);
  const keys = new Set(questions.map((q) => questionKey(q.question)));

  it("reads the extension's recorded questions, with their options", () => {
    const sponsorship = questions.find(
      (q) =>
        q.question ===
        'Will you now or in the future require sponsorship for an employment visa status?',
    );
    expect(sponsorship).toMatchObject({ kind: 'yes_no', options: ['Yes', 'No'] });
    expect(keys.size).toBeGreaterThan(500);
  });

  it("reads the api's recorded Greenhouse and Workable replies too", () => {
    // Monzo's form on Greenhouse (greenhouse-monzo-6635595.json).
    expect(
      questions.some((q) =>
        q.question.startsWith('If you’d like to, please share your preferred pronouns'),
      ),
    ).toBe(true);
  });

  it('leaves out the fields of a row of the work history, which mean nothing alone', () => {
    // Asked only inside a job or a school of the work history on the recorded forms.
    for (const key of ['end date year', 'i currently work here', 'title'])
      expect(keys.has(key)).toBe(false);
  });
});
