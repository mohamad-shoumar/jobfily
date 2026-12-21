import {
  categoryOf,
  isAboutCompany,
  plainWords,
  questionKey,
  sameSubject,
  type SavedAnswer,
} from '@jobfily/shared';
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

/**
 * An answer kept for all jobs is used only for a question of a kind that is the same at every company.
 * A wording no rule knows is left: most questions of yes and no are about this job, or a consent.
 */
const TOOL =
  '(?!the |these |those |this |our |all |any |such |similar |each |following |required )';
const SAME_EVERYWHERE = anyOf([
  // What they know and have done.
  `(?:how many )?years (?:of )?(?:\\w+ ){0,3}experience (?:do you have )?(?:with|in|using) ${TOOL}`,
  `do you have (?:(?:any|prior|previous|professional|commercial|hands on|work|working) )*experience (?:working )?(?:with|in|using) ${TOOL}`,
  '(?:which|what)(?: of these)?(?: programming| spoken)? languages (?:do|can) you',
  '(?:level of|proficiency in|fluency in) (?:english|german|french|spanish|dutch|italian|portuguese|polish)',
  '(?:english|german|french|spanish|dutch|italian|portuguese|polish) (?:level|proficiency|fluency)',
  '(?:highest )?level of education|gpa|grade point average',
  '(?:driving|drivers?) licen[cs]e',
  'favou?rite (?:programming )?(?:language|editor|framework|book|tool)',
  // About themselves, in their own words.
  '^(?:please )?(?:describe|tell(?: me)? about|share) (?:an?|the|your) .*you(?:r|ve|d)?|what are you looking for',
  '(?:about|describe|introduce) yourself|(?:hobby|hobbies|pastimes|superpower|fun fact)|(?:free|spare) time',
  '(?:are you|youre|you are|you were) (?:most |the most )?proud(?:est)? of|your (?:proudest|biggest|greatest) (?:achievement|accomplishment|strength|weakness|challenge)s?',
  'your (?:strengths|weaknesses)|motivates you|(?:a|any) (?:time|situation) (?:when |where |in which )?you|a (?:\\w+ )?project (?:that )?you',
]);
/** The whole label. */
const SAME_LABEL =
  /^(?:your |other )?(?:linkedin|github|gitlab|portfolio|personal website|website|blog|twitter|stack ?overflow|kaggle|middle name|languages|skills|hobbies|interests|strengths|weaknesses|introduction|bio|about me|summary)(?: (?:profile|url|link|page))*$/;
/** Of such kinds too, but it points at one job, one company, one place or one day, or wants a promise. */
const BOUND_TO_JOB = anyOf([
  'here|we|company|firm|organi[sz]ation|employer|employees?|employed|staff|colleagues?|subsidiar\\w+',
  'apply|applying|applied|application|interview\\w*|hir(?:e|ed|ing)|join|joining|message to|worked (?:for|at)',
  'referr?(?:ed|al)|relatives?|related to|family members?|friends?|know (?:any|some)(?:one|body)',
  'attract\\w*|excites?|interests? you|interested|posting|vacancy|opening|job|role|position|(?:the|this|our|which|what) team|department',
  'product|mission|platform|client|customer|recruiter|offers?|industry|sector|domain|field',
  // What this posting asks for.
  'this|these|those|everything|descri(?:bed|ption)|at least|requir\\w+|must|minimum|necessary|needed|relevant|following|listed|above|below|mentioned|stack|fit|suitable|qualif\\w+|criteria|candidate',
  // Another place, range or sum.
  'offices?|commut\\w+|on ?site|hybrid|in person|relocat\\w+|locals?|location|miles|km|kilomet\\w+|distance|country|countries|city',
  'range|budget|package|you (?:currently )?(?:live|reside|based|located)|(?:live|living|residing|based|located) (?:in|near|within)',
  // What may have changed, or is theirs to give each time.
  'current(?:ly)?|now|today|recent(?:ly)?|permission|allow|agree|sign|willing|availab\\w+|notice|leave',
  // What no answer in general may say.
  'visas?|sponsor\\w*|permits?|authori[sz]\\w+|immigration|citizen\\w*|residen\\w+|passport|rights?|legal\\w*|convict\\w*|criminal|disabilit\\w+|health|address|age',
]);
/** "Do you have a driving licence and a car?" */
const TWO_IN_ONE = /^(?:do|are|have|can|is|did|will|would)\b.*\b(?:and|or)\b/;
/** Boxes for anything, about whatever came before. */
const FOLLOW_UP =
  /^(?:if|wenn|falls) |\b(?:please specify|specify other|previous question|previous answer|anything else)\b/;
const PAY = /\b(?:salary|compensation|remuneration|pay|ctc|gehalt\w*)\b/;
const PAY_WANTED =
  /^(?:(?:what (?:is|are) )?your |my )?(?:(?:desired|expected|target|minimum|annual|yearly|gross|base|total) )*(?:salary|compensation|remuneration|pay|ctc|gehalt\w*)(?: (?:expectations?|requirements?|desired|expected|per|year|month|hour|annum|gross|gbp|usd|eur|cad|aud|chf|inr))*$/;
const START =
  /^(?:(?:when|how soon|what date) (?:can|could|are|would) you (?:able to |available to )?(?:start|begin|join)|(?:(?:your|earliest|possible|available|expected) )*(?:start(?:ing)?(?: date)?|availability|date available))$/;
/** How they heard of the job: a referral is true of one job only. */
const HEARD =
  /^(?:how|where) did you (?:first )?(?:hear|find|learn|come across|discover|see)\b|\b(?:hear|heard|find out|found out|learn(?:ed|t)?) (?:about|of) (?:us|this|the|our)\b|^(?:referral |application |candidate )?source$/;

/** "Dear Acme team", "your company". */
const TO_ONE_COMPANY = /^(?:hi|hello|hey|dear)\b|\byour (?:company|team|product|mission|firm)\b/;

/** A time from an offer on, which is as true now as on the day it was written. */
const LENGTH =
  /^(?:(?:i|can|start|available|in|within|after|about|around|with|from|of|an?|the|my|offer|notice|period|\d{1,3}(?= (?:(?:to|or) )?(?:\d{1,3} )?(?:days?|weeks?|months?)\b)|one|two|three|four|six|days?|weeks?|months?|immediately|asap|now|anytime|any time|at once|right away|as soon as possible|flexible)(?: |$))+$/;
/** "Next Monday" was said on another day. */
const FROM_THAT_DAY = /\b(?:next|this|today|tomorrow|\w+day)\b/i;
/** Whether a time written as text may have passed: only a length of time, or a later year, has not. */
function mayHavePassed(answer: string, today: Date): boolean {
  if (LENGTH.test(plainWords(answer))) return false;
  const years = answer.match(/\b20\d\d\b/g)?.map(Number) ?? [];
  return FROM_THAT_DAY.test(answer) || !years.some((year) => year > today.getFullYear());
}

/**
 * Whether an answer kept for all jobs may be put in this question at all: not in a cover letter, a
 * consent, how they heard of the job, a follow-up or two questions in one, and never an answer that
 * names this company or the one it was written for. Returns the question's words, or null.
 */
function mayReuse(ask: Ask, kept: SavedAnswer): string | null {
  const { question } = ask.field;
  if (ask.field.meaning === 'cover_letter' || mayBeConsent(ask.field, ask.options)) return null;
  // In "tell us about yourself" the company only asks.
  const asked = question.replace(/\b(tell|share with) us\b/gi, '$1');
  const key = plainWords(asked);
  const { company } = ask.plan.job;
  if (HEARD.test(key) || isAboutCompany(asked, kept.answer, company)) return null;
  // Saved at one company and naming it: about that company, whatever the question.
  if (kept.source && isAboutCompany('', kept.answer, kept.source.company)) return null;
  if (TWO_IN_ONE.test(key) || FOLLOW_UP.test(key) || TO_ONE_COMPANY.test(plainWords(kept.answer)))
    return null;
  if (ask.named.length > 0 || /\b(?:EUROPE|COMPANY)\b/.test(ask.ask)) return null;
  return key;
}

/** An answer kept for all jobs, when it holds for this one too. */
export function keptForAll(ask: Ask): Answer | null {
  const { question } = ask.field;
  const kept = find(ask.plan.savedAnswers, question);
  const key = kept && mayReuse(ask, kept);
  if (!kept || !key) return null;

  const isPay = PAY.test(key);
  const isStart = START.test(key);
  if (isPay && !(PAY_WANTED.test(key) && isPaidThere(question, kept.answer, ask.plan))) return null;
  if (isStart && (!mayStart(ask) || datePassed(ask, kept.answer))) return null;
  const same =
    isPay ||
    isStart ||
    SAME_LABEL.test(key) ||
    (SAME_EVERYWHERE.test(key) && !BOUND_TO_JOB.test(key.replace(/\bof these (?=languages)/, '')));
  return same ? fit(ask, kept.answer) : null;
}

/** A start that has passed says nothing about this job. */
const datePassed = ({ today }: Ask, answer: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(answer.trim())
    ? new Date(`${answer.trim()}T23:59:59`) < today
    : mayHavePassed(answer, today);

const MONTH_MS = 30.44 * 24 * 60 * 60 * 1000;
const YES_OR_NO = /^(?:yes|no|y|n|oui|non|ja|nein|si|sí)$/;

/**
 * The answer saved for these words, or else for another wording of the same question, when the categories table is confident of both (plan.questionCategories) and their
 * category may be reused (`reuse`), with the same subject. Only one answer text, younger than the
 * category's expiry, and only under the same locks as any answer kept for all jobs.
 */
export function keptByCategory(ask: Ask): Answer | null {
  const { plan, field, today } = ask;
  const known = new Map((plan.questionCategories ?? []).map((ref) => [ref.key, ref]));
  if (known.size === 0) return null;
  const asked = known.get(questionKey(field.question));
  const category = asked && categoryOf(asked.category);
  if (!asked || category?.reuse !== 'reuse' || !category.sameAnswer) return null;
  const oldest = category.expiresAfterMonths
    ? today.getTime() - category.expiresAfterMonths * MONTH_MS
    : -Infinity;
  // An answer saved for these very words is the only one looked at: never one of another wording.
  const exact = find(plan.savedAnswers, field.question);
  const kept = (exact ? [exact] : plan.savedAnswers).filter((answer) => {
    const ref = known.get(questionKey(answer.question));
    return (
      ref?.category === asked.category &&
      sameSubject(ref.subject, asked.subject) &&
      Date.parse(answer.updatedAt) >= oldest
    );
  });
  const texts = new Set(kept.map((answer) => answer.answer.trim()));
  if (texts.size !== 1 || !mayReuse(ask, kept[0]!)) return null;
  // A Yes saved for "do you have experience with X?" says nothing in "describe your experience".
  if (isText(ask) && YES_OR_NO.test(plainWords(kept[0]!.answer))) return null;
  return fit(ask, kept[0]!.answer);
}
