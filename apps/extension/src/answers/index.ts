import { questionKey, type AutofillPlan } from '@jobfily/shared';
import type { Answer, AnswerSource, Field } from '../form/types';
import { adjustments, adult, clearance, voluntary } from './about';
import { currentJob, education, experience, rowAnswer } from './history';
import { isChoice } from './options';
import { citizenship, permission, permittedCountries } from './permission';
import { keptForAll, keptForJob } from './saved';
import { contractor, onsite, pay, relocate, start, travel } from './terms';
import { contact, home, isSomebodyElses, link, name, phoneCountry, residence } from './who';
import { asksOf, core, isConditional, type Ask } from './wording';

export interface Found {
  answer: Answer;
  source: AnswerSource;
}

/** What only the user may say: consents, signatures, and questions that check for a person. */
const CONSENT =
  /\b(?:agree|consent\w*|acknowledge\w*|certif(?:y|ication that)|hereby|attest|declare|(?:privacy|data protection) (?:policy|notice|statement)|gdpr|terms (?:and conditions|of (?:use|service))|opt in|opt out|truthful|accurate|background check|talent (?:pool|community|network)|future (?:job|jobs|openings|opportunities|roles)|i understand|i have read|do you understand|do you confirm)\b/;
const PERSON_CHECK =
  /\bhuman\b(?! (?:resources|capital|rights|centered|computer|in the loop|review|factors))|\b(?:robot|captcha)\b|\byou are (?:an? )?(?:\w+ ){0,3}(?:ai|llm|bot|agent|language model)\b/;
const SUM = /\bwhat is \d+\s*[+x×*-]\s*\d+/i;
const SIGNATURE = /\bsignature\b|^sign(?:ed)?\b/;
const isForTheUser = ({ question }: Field) => {
  const key = questionKey(question);
  return (
    [CONSENT, PERSON_CHECK, SIGNATURE].some((pattern) => pattern.test(key)) || SUM.test(question)
  );
};

const CV = /^(?:(?:upload|attach) )?(?:resume(?: cv)?|cv(?: resume)?|curriculum vitae|lebenslauf)$/;

type Topic = (ask: Ask) => Answer | null;
const PROFILE: Topic[] = [
  ...[name, contact, phoneCountry, link, home, residence],
  ...[permission, permittedCountries, citizenship],
  ...[pay, start, relocate, onsite, travel, contractor],
  ...[voluntary, adult, clearance, adjustments],
];
const HISTORY: Topic[] = [currentJob, experience, education];
/** Questions about the past, which only look like those about what the user would do. */
const PAST = /^(?:have|had|did|were|has|was) (?:you|your)\b/;

/** What the profile or work history says to one asking sentence, when all topics that match agree. */
function known(ask: Ask): Found | null {
  if (isConditional(ask.ask) || PAST.test(ask.ask)) return null;
  const from = (topics: Topic[], source: AnswerSource): Found[] =>
    topics.flatMap((topic) => {
      const answer = topic(ask);
      return answer ? [{ answer, source }] : [];
    });
  return agreed([...from(PROFILE, 'profile'), ...from(HISTORY, 'work_history')]);
}
const agreed = (found: (Found | null)[]): Found | null =>
  found.every((one) => JSON.stringify(one?.answer) === JSON.stringify(found[0]?.answer))
    ? (found[0] ?? null)
    : null;

/**
 * The answer to a question from what the user told us; null leaves it for the user. An answer kept
 * for this job comes first, then the profile and work history, then an answer kept for all jobs.
 * Nothing is guessed: a question with one word the rules do not know is left.
 */
export function answerFor(
  field: Field,
  options: string[],
  plan: AutofillPlan,
  today: Date,
): Found | null {
  if (field.userOnly || isForTheUser(field)) return null;
  const asks = asksOf(field, options, plan, today);
  const first = asks[0];
  if (!first || (isChoice(first) && options.length === 1)) return null;

  if (field.row) {
    const answer = rowAnswer(first);
    return answer && { answer, source: 'work_history' };
  }
  if (field.kind === 'file') {
    const isCv = field.meaning === 'resume' || (field.meaning === null && CV.test(core(first.ask)));
    return isCv && plan.resume ? { answer: { kind: 'resume' }, source: 'resume' } : null;
  }
  if (isSomebodyElses(first) || field.meaning === 'resume') return null;

  const forJob = keptForJob(first);
  if (forJob !== undefined) return forJob && { answer: forJob, source: 'job' };
  if (field.meaning === 'cover_letter') return null;

  const found = agreed(asks.map(known));
  if (found) return found;
  const saved = keptForAll(first);
  return saved && { answer: saved, source: 'saved' };
}

/** How many rows the user has for a form's repeatable lists. */
export function rowCounts({ workHistory }: AutofillPlan): { work: number; education: number } {
  return { work: workHistory.work.length, education: workHistory.education.length };
}

/** Lists the site searches as one types, and months, whose order is known. */
const KNOWN_UNOPENED = ['school', 'location', 'city', 'start_month', 'end_month'];

/** Whether the field's options must be loaded before answerFor can decide. */
export function needsOptions(field: Field): boolean {
  const choice = field.kind === 'choice' || field.kind === 'multi_choice';
  const known = field.meaning !== null && KNOWN_UNOPENED.includes(field.meaning);
  return choice && field.options.length === 0 && !field.userOnly && !known;
}
