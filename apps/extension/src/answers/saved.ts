import { isAboutCompany, plainWords, questionKey, type SavedAnswer } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { mayBeConsent } from './consent';
import { isText, only } from './options';
import { mayStart } from './permission';
import { isPaidThere } from './terms';
import { anyOf, type Ask } from './wording';

/** Answers the user kept: for this job, and for all jobs. */

/** The longest question an answer is saved with; of a longer one only the start would be known. */
const MAX_QUESTION = 1000;

const find = (kept: SavedAnswer[], question: string) => {
  const key = question.trim().length > MAX_QUESTION ? '' : questionKey(question);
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
  return kept && !mayBeConsent(ask.field, ask.options) ? fit(ask, kept.answer) : undefined;
}

/** The same words mean something else at the next company, or after another question. */
const FOLLOW_UP =
  /^(?:if|wenn|falls) |\b(?:please specify|specify other|above|previous question|previous answer|anything else)\b|^(?:(?:please )?(?:explain|elaborate|describe)(?: why)?|other|why|comments?|details?|notes?|message|additional (?:information|comments?|details))$/;
const BOUND_TO_JOB = anyOf([
  'here|we|company|firm|organi[sz]ation|employer|employees?|employed|staff|colleagues?|subsidiar\\w+',
  'apply|applying|applied|application|interviewed|hir(?:e|ed|ing)|join|joining|message to|worked (?:for|at)',
  'referr?(?:ed|al)|relatives?|related to|family members?|friends?|know (?:any|some)(?:one|body)',
  'attract\\w*|excites?|interests? you|posting|vacancy|opening',
  '(?:the|this) (?:job|team|product|mission|platform|posting|location|country|city|area|office)',
  // Another place, range or sum.
  'offices?|commut\\w+|on ?site|hybrid|in person|relocat\\w+|locals?|location|miles|km|kilomet\\w+|distance',
  'range|budget|package|you (?:currently )?(?:live|reside|based|located)|(?:live|living|residing|based|located) (?:in|near|within)',
]);
const PERMISSION =
  /\b(?:visas?|sponsor\w*|permits?|authori[sz]\w+|immigration|citizens?|residents?|legally|employable|(?:right|eligible|allowed) to (?:work|be employed))\b/;
const PAY = /\b(?:salary|compensation|remuneration|pay|rate(?! your)|ctc|gehalt\w*)\b/;
const START = /\b(?:start(?:ing)? date|(?:can|could|to) start|available|availability)\b/;
/** "Dear Acme team", "your company". */
const TO_ONE_COMPANY = /^(?:hi|hello|hey|dear)\b|\byour (?:company|team|product|mission|firm)\b/;

/** An answer kept for all jobs, when it holds for this one too. */
export function keptForAll(ask: Ask): Answer | null {
  const { question } = ask.field;
  const kept = find(ask.plan.savedAnswers, question);
  if (!kept || ask.field.meaning === 'cover_letter' || mayBeConsent(ask.field, ask.options))
    return null;
  const key = plainWords(question);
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
  if (FOLLOW_UP.test(key) || TO_ONE_COMPANY.test(plainWords(kept.answer))) return null;
  if (PERMISSION.test(key) && ask.named.length === 0) return null;
  if (START.test(key) && !mayStart(ask)) return null;
  if (PAY.test(key) && !isPaidThere(question, kept.answer, ask.plan)) return null;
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
