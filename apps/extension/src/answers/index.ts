import type { AutofillPlan } from '@jobfily/shared';
import type { Answer, AnswerSource, Field } from '../form/types';
import { adjustments, adult, clearance, voluntary } from './about';
import { isForTheUser } from './consent';
import { currentJob, education, experience, rowAnswer } from './history';
import { isChoice } from './options';
import { citizenship, permission, permittedCountries } from './permission';
import { sponsorshipDetails, statusInWords } from './permission';
import { keptByCategory, keptForAll, keptForJob } from './saved';
import { contractor, onsite, pay, relocate, start, travel } from './terms';
import { contact, home, isOfAnEmployer, isSigned, isSomebodyElses, link, name } from './who';
import { phoneCountry, residence, residenceCountry } from './who';
import { asksOf, core, isConditional, type Ask } from './wording';

export interface Found {
  answer: Answer;
  source: AnswerSource;
}

const CV = /^(?:(?:upload|attach) )?(?:resume(?: cv)?|cv(?: resume)?|curriculum vitae|lebenslauf)$/;

type Topic = (ask: Ask) => Answer | null;
/** What employers and schools have as well: "Phone", "City", "Start date". */
const OF_ANYONE: Topic[] = [name, contact, link, phoneCountry, home, start];
const PROFILE: Topic[] = [
  ...[residence, residenceCountry, permission, permittedCountries, citizenship, statusInWords],
  ...[pay, relocate, onsite, travel, contractor],
  ...[voluntary, adult, clearance, adjustments],
];
const HISTORY: Topic[] = [currentJob, experience, education];
/** "I am a citizen" beside a lone box: to tick it is to sign it, in a way. */
const STATEMENT = /^(?:i|im|ive|my|(?:please )?(?:confirm|verify|certify|state)) /;
/** "Answer No if you need sponsorship": what yes and no mean is not what the question says. */
const INSTRUCTED = /\b(?:answer|select|choose|say|enter|tick|check|put)\s+["“'‘]?(?:yes|no)\b/i;
/** Questions about the past, which only look like those about what the user would do. */
const PAST = /^(?:have|had|did|were|has|was) (?:you|your)\b/;

/** What the profile or work history says to one asking sentence, when all topics that match agree. */
function known(ask: Ask): Found | null {
  if (PAST.test(ask.ask)) return null;
  // "If you need sponsorship, when?" is answered only when the profile says they do.
  if (isConditional(ask.ask)) {
    const answer = isOfAnEmployer(ask) ? null : sponsorshipDetails(ask);
    return answer && { answer, source: 'profile' };
  }
  const from = (topics: Topic[], source: AnswerSource): Found[] =>
    topics.flatMap((topic) => {
      const answer = topic(ask);
      return answer ? [{ answer, source }] : [];
    });
  return agreed([
    ...from(isOfAnEmployer(ask) ? PROFILE : [...OF_ANYONE, ...PROFILE], 'profile'),
    ...from(HISTORY, 'work_history'),
  ]);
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
  if (field.userOnly || isForTheUser(field.question)) return null;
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
  const isStatement = field.kind === 'yes_no' && options.length === 0 && STATEMENT.test(first.ask);
  if (field.meaning === 'cover_letter' || isStatement) return null;

  // Two questions in one field have no one answer, unless the second is the first in another language.
  const isOne =
    (asks.length === 1 || /\?\s+\/\s/.test(field.question)) && !INSTRUCTED.test(field.question);
  const found = isOne ? agreed(asks.map(known)) : null;
  if (found) return found;
  if (isOfAnEmployer(first) || isSigned(first)) return null;
  const saved = keptForAll(first) ?? keptByCategory(first);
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
