import { isAboutCompany, questionKey, type SavedAnswer } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { isText, only } from './options';
import type { Ask } from './wording';

/** Answers the user kept: for this job, and for all jobs. */

const find = (kept: SavedAnswer[], question: string) => {
  const key = questionKey(question);
  return key === '' ? null : (kept.find((answer) => questionKey(answer.question) === key) ?? null);
};

/** A kept answer in the field's own form; null when it does not fit. */
function fit(ask: Ask, answer: string): Answer | null {
  const { kind } = ask.field;
  const value = answer.trim();
  if (isText(ask)) return { kind: 'text', text: value };
  if (kind === 'number') {
    const digits = value.replace(/(?<=\d)[,\s](?=\d{3}\b)/g, '');
    return /^-?\d+(?:\.\d+)?$/.test(digits) ? { kind: 'text', text: digits } : null;
  }
  if (kind === 'date')
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? { kind: 'date', date: value } : null;
  if (kind === 'file') return null;
  const wanted =
    kind === 'multi_choice' ? value.split('\n').filter((line) => line.trim()) : [value];
  const chosen = wanted.flatMap((line) => {
    const exact = ask.options.filter((option) => option.trim() === line.trim());
    if (exact.length === 1) return exact;
    const found = only(ask.options, (option) => questionKey(option) === questionKey(line));
    return found?.kind === 'options' ? found.options : [];
  });
  return chosen.length > 0 && chosen.length === wanted.length
    ? { kind: 'options', options: chosen }
    : null;
}

/** An answer kept for this job: undefined when there is none, null when it does not fit. */
export function keptForJob(ask: Ask): Answer | null | undefined {
  const kept = find(ask.plan.jobAnswers, ask.field.question);
  return kept ? fit(ask, kept.answer) : undefined;
}

/** The same words mean something else at the next company, or after another question. */
const FOLLOW_UP =
  /^(?:if|wenn|falls) |\b(?:please specify|specify other|above|previous question|previous answer)\b|^(?:other|please (?:explain|elaborate|describe))$/;
const BOUND_TO_JOB =
  /\b(?:office|commut\w+|on ?site|hybrid|in person|relocat\w+|here|we|this (?:job|location|country|city|office)|the (?:job|location|country|city|company|team|office)|applying|applied|employed by|worked (?:for|at)|referred|referral|relatives?|family members?)\b/;
const PERMISSION =
  /\b(?:visas?|sponsor\w*|work permit|authori[sz]\w+|right to work|eligible to work)\b/;
const PAY = /\b(?:salary|compensation|remuneration|pay|rate|ctc|gehalt\w*)\b/;
const CURRENCY = /[£$€₹]|\b(?:GBP|USD|EUR|CAD|AUD|CHF|INR|PLN|SEK|NOK|DKK|SGD|AED|NZD)\b/i;

/** An answer kept for all jobs, when it holds for this one too. */
export function keptForAll(ask: Ask): Answer | null {
  const { question } = ask.field;
  const kept = find(ask.plan.savedAnswers, question);
  if (!kept || ask.field.meaning === 'cover_letter') return null;
  const key = questionKey(question);
  if (isAboutCompany(question, kept.answer, ask.plan.job.company)) {
    // "How did you hear about us?" is about the user, unless the answer names the company.
    if (
      !/^how did you (?:hear|find out|learn) about (?:us|this (?:job|role|position|opportunity))\b/.test(
        key,
      )
    )
      return null;
    if (isAboutCompany('', kept.answer, ask.plan.job.company)) return null;
  } else if (BOUND_TO_JOB.test(key)) return null;
  if (FOLLOW_UP.test(key)) return null;
  if (PERMISSION.test(key) && ask.named.length === 0) return null;
  if (PAY.test(key) && !CURRENCY.test(`${question} ${kept.answer}`)) return null;
  const answer = fit(ask, kept.answer);
  // A start date that has passed says nothing about this job.
  const { today } = ask;
  if (
    answer?.kind === 'date' &&
    new Date(`${answer.date}T23:59:59`) < today &&
    !/\bbirth\b/.test(key)
  )
    return null;
  return answer;
}
