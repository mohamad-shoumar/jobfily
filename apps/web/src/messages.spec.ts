import { describe, expect, it } from 'vitest';
import { failureOf } from './http';
import { messageFor, problemMessage } from './messages';

describe('what a refused work history or answer says', () => {
  it('names the part to check, in the app’s own words', () => {
    expect(problemMessage('work.3.description: a character that cannot be saved')).toBe(
      'Some of your work history could not be saved. Please check it and try again.',
    );
    expect(problemMessage('education.0.school: Too small')).toBe(
      'Some of your work history could not be saved. Please check it and try again.',
    );
    expect(problemMessage('work: too much text')).toBe(
      'Your jobs have more text than Jobfily can keep. Please shorten the descriptions.',
    );
    expect(problemMessage('question: about one company only')).toBe(
      'This answer is about one company, so it cannot be saved for every job.',
    );
    expect(problemMessage('answer: Too small')).toBe(
      'This answer could not be saved. Please check it and try again.',
    );
  });

  it('a refusal with such a problem never reads as a problem with filters', () => {
    const failure = failureOf(400, { problems: ['answer: Too big'] }, null);
    expect(messageFor(failure)).not.toContain('filters');
  });
});

it('a full tracker, and a history saved meanwhile, each say what to do', () => {
  expect(messageFor(failureOf(409, { error: 'too_many' }, null))).toContain('Remove some');
  expect(messageFor(failureOf(409, { error: 'changed' }, null))).toContain('Reload the page');
});
