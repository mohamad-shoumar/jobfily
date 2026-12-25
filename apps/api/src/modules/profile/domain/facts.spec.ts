import { describe, expect, it } from 'vitest';
import { fillEmptyFacts, takeBackFacts } from './facts.js';

// A fact typed on a form fills the profile only where it is empty: the profile is the user's own,
// and what they wrote there is never written over by a form.

const PAY = { ask: 85000, currency: 'EUR', period: 'year' } as const;

describe('a fact typed on a form', () => {
  it('fills an empty notice period and an empty pay, and keeps the rest of each group', () => {
    const answers = { work: { onsite: true }, home: { city: 'Porto' } };
    expect(fillEmptyFacts(answers, { noticePeriod: 'one_month', pay: PAY })).toEqual({
      answers: {
        work: { onsite: true, noticePeriod: 'one_month' },
        home: { city: 'Porto' },
        pay: PAY,
      },
      filled: ['noticePeriod', 'pay'],
    });
    expect(fillEmptyFacts({}, { noticePeriod: 'now' }).answers).toEqual({
      work: { noticePeriod: 'now' },
    });
  });

  it('never writes over what the profile says', () => {
    const answers = { work: { noticePeriod: 'two_weeks' }, pay: { ...PAY, ask: 90000 } };
    expect(fillEmptyFacts(answers, { noticePeriod: 'one_month', pay: PAY })).toEqual({
      answers,
      filled: [],
    });
  });

  it('an empty pay in another currency or period is not this one: it stays empty', () => {
    for (const pay of [{ currency: 'GBP' }, { period: 'month' }]) {
      const answers = { pay };
      expect(fillEmptyFacts(answers, { pay: PAY })).toEqual({ answers, filled: [] });
    }
    const same = { pay: { currency: 'EUR', period: 'year', floor: 70000 } };
    expect(fillEmptyFacts(same, { pay: PAY }).answers).toEqual({ pay: { ...PAY, floor: 70000 } });
  });

  it('is taken back only while the profile still holds it', () => {
    const filled = fillEmptyFacts(
      { work: { onsite: true } },
      { noticePeriod: 'one_month', pay: PAY },
    );
    expect(takeBackFacts(filled.answers, { noticePeriod: 'one_month', pay: PAY })).toEqual({
      work: { onsite: true },
      pay: { currency: 'EUR', period: 'year' },
    });
    // Changed on the profile page since: theirs now.
    const changed = { work: { noticePeriod: 'two_weeks' }, pay: { ...PAY, ask: 90000 } };
    expect(takeBackFacts(changed, { noticePeriod: 'one_month', pay: PAY })).toEqual(changed);
  });
});
