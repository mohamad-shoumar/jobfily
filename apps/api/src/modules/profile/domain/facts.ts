import type { Answers } from './profile.js';

/**
 * Facts the user typed on a form that the profile has a field for (packages/shared ProfileFacts).
 * A fact fills its field only while it is empty; the profile is never written over from a form.
 */

export type Fact = 'noticePeriod' | 'pay';

export interface Facts {
  noticePeriod?: string;
  pay?: { ask: number; currency: string; period: string };
}

type Group = Readonly<Record<string, unknown>>;

const groupOf = (answers: Answers, name: string): Group => {
  const group = answers[name];
  return typeof group === 'object' && group !== null ? (group as Group) : {};
};
const isEmpty = (value: unknown) => value === undefined || value === null;

/** An empty pay takes the fact when it names no other currency or period. */
function payTakes(pay: Group, fact: NonNullable<Facts['pay']>): boolean {
  return (
    isEmpty(pay.ask) &&
    (isEmpty(pay.currency) || pay.currency === fact.currency) &&
    (isEmpty(pay.period) || pay.period === fact.period)
  );
}

/** The answers with each fact put in its empty field, and which facts were. */
export function fillEmptyFacts(
  answers: Answers,
  facts: Facts,
): { answers: Answers; filled: Fact[] } {
  const next: Record<string, unknown> = { ...answers };
  const filled: Fact[] = [];
  const work = groupOf(answers, 'work');
  if (facts.noticePeriod !== undefined && isEmpty(work.noticePeriod)) {
    next.work = { ...work, noticePeriod: facts.noticePeriod };
    filled.push('noticePeriod');
  }
  const pay = groupOf(answers, 'pay');
  if (facts.pay !== undefined && payTakes(pay, facts.pay)) {
    next.pay = { ...pay, ...facts.pay };
    filled.push('pay');
  }
  return { answers: filled.length > 0 ? next : answers, filled };
}

/**
 * The answers with the facts taken out again where the profile still says them: the notice period,
 * and the pay asked for. Currency and period stay: they may have been there before.
 */
export function takeBackFacts(answers: Answers, facts: Facts): Answers {
  const next: Record<string, unknown> = { ...answers };
  const work = groupOf(answers, 'work');
  if (facts.noticePeriod !== undefined && work.noticePeriod === facts.noticePeriod) {
    const { noticePeriod: _, ...rest } = work;
    next.work = rest;
  }
  const pay = groupOf(answers, 'pay');
  const { ask, currency, period } = facts.pay ?? {};
  if (ask !== undefined && pay.ask === ask && pay.currency === currency && pay.period === period) {
    const { ask: _, ...rest } = pay;
    next.pay = rest;
  }
  return next;
}
