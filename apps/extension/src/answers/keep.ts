import { type AutofillPlan, plainWords, type ProfileFacts } from '@jobfily/shared';
import type { Field } from '../form/types';
import { keptForAll } from './saved';
import { noticeStated, payWanted } from './terms';
import { isOfAnEmployer, isSigned } from './who';
import { asksOf, type Ask } from './wording';

/**
 * What is kept of an answer the user gave on a form. It is always kept for the job; for all jobs too
 * only when the rules that fill answers kept for all jobs would fill it here (saved.ts: a question
 * that is the same everywhere, an answer that names no company), so when unsure it stays with this
 * job. A fact the profile has an empty field for fills that field.
 */
export interface Keeping {
  forAllJobs: boolean;
  /** Null when there is none, or its field holds something already. */
  profile: ProfileFacts | null;
}

/** Each company is found in its own way. */
const HEARD = /^how did you (?:first )?(?:hear|find out|learn) about\b/;

export function keeping(field: Field, answer: string, plan: AutofillPlan, today: Date): Keeping {
  const candidate = { question: field.question, answer, updatedAt: today.toISOString() };
  // As if it were kept for all jobs already: would it fill this form?
  const asKept = { ...plan, savedAnswers: [candidate], jobAnswers: [] };
  const [first] = asksOf(field, field.options, asKept, today);
  if (!first) return { forAllJobs: false, profile: null };
  const forAllJobs =
    !HEARD.test(plainWords(field.question)) &&
    !isOfAnEmployer(first) &&
    !isSigned(first) &&
    keptForAll(first) !== null;
  return { forAllJobs, profile: factsOf(first, answer, plan) };
}

function factsOf(ask: Ask, answer: string, plan: AutofillPlan): ProfileFacts | null {
  const facts: ProfileFacts = {};
  const notice = plan.answers.work?.noticePeriod ? null : noticeStated(ask, answer);
  if (notice) facts.noticePeriod = notice;
  const pay = plan.answers.pay?.ask ? null : payWanted(ask, answer);
  if (pay) facts.pay = pay;
  return Object.keys(facts).length > 0 ? facts : null;
}
