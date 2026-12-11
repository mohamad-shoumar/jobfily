import { describe, expect, it } from 'vitest';
import { text, yesNo } from './made-up';

// Rules that no question of the real forms read so far (questions.spec.ts) depends on alone. The
// questions here are put together from the wordings of those forms.

describe('two rules that disagree leave the question', () => {
  const MAY_WORK = 'Are you legally authorized to work in the United Kingdom?';
  const NEEDS_VISA = 'Will you now or in the future require visa sponsorship?';

  it('two questions in one field, whose answers are Yes and No', () => {
    expect(yesNo(MAY_WORK)).toBe('Yes');
    expect(yesNo(NEEDS_VISA)).toBe('No');
    expect(yesNo(`${MAY_WORK} / ${NEEDS_VISA}`)).toBeNull();
  });
});

// The form's markup may say "location" of such a box too, which is enough for a plain question.
describe('a question that starts with a condition is left, whatever its box is called', () => {
  it.each([
    ['What is your current location?', 'If not, what is your current location?', 'location'],
    ['Phone', 'If you need a visa, phone', 'phone'],
    ['Email', 'If yes, email', 'email'],
  ] as const)('%s', (question, conditional, meaning) => {
    expect(text(question, {}, { meaning })).not.toBeNull();
    expect(text(conditional, {}, { meaning })).toBeNull();
  });
});
