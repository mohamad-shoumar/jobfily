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

describe('a question that starts with a condition is left', () => {
  it.each([
    ['Where are you currently located?', 'If not, where are you currently located?'],
    ['What is your current location?', 'If yes, what is your current location?'],
    ['Phone', 'If you are in Berlin, phone'],
  ])('%s', (question, conditional) => {
    expect(text(question)).not.toBeNull();
    expect(text(conditional)).toBeNull();
  });
});
