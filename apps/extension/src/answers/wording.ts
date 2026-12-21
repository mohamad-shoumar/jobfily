import { plainWords, type AutofillPlan } from '@jobfily/shared';
import type { Field } from '../form/types';
import { countriesIn, type Named } from './countries';

/**
 * One asking sentence of a question, in a plain form: lower case, no accents or punctuation, with
 * COUNTRY, EUROPE, HOMECITY and COMPANY where it names one. The rules for each topic read this.
 */
export interface Ask {
  field: Field;
  options: string[];
  plan: AutofillPlan;
  today: Date;
  ask: string;
  /** The countries the sentence names. */
  named: Named[];
  /** The sentence as written, without the company's name and examples. */
  written: string;
  /** The whole question as written. */
  whole: string;
  /** Countries named only around the sentence ("This role is based in Spain."). */
  around: Named[];
  /** The other sentences as written, without the company's name. */
  context: string;
  /** It asks for more than one word: "if so, which?", "please specify". */
  wantsMore: boolean;
}

/** Words that change nothing about what a question asks. */
const FILLER = new Set(
  `a an the of to in for at on is are am be do does you your yours yourself i my me we us our will would
  can could should have has please kindly this that it its and or as with from by role position job
  opportunity COMPANY provide share give select choose all apply one confirm let know tell indicate`.split(
    /\s+/,
  ),
);

/** Whether `text` says nothing beyond `words`: one word we do not know may change what is asked. */
export function saysOnly(text: string, words: Set<string>): boolean {
  return text.split(' ').every((word) => word === '' || FILLER.has(word) || words.has(word));
}
/** A pattern for any of these, as whole words. */
export const anyOf = (patterns: string[]) => new RegExp(`\\b(?:${patterns.join('|')})\\b`);
export const wordSet = (words: string) => new Set(words.trim().split(/\s+/));

/** A label without its polite words: "Please share your LinkedIn URL" → "linkedin url". */
const POLITE =
  /(?<=^(?:please )?)(?:enter|type|input)\b|\b(?:please|kindly|share|provide|add|give|tell|confirm|fill|us|what|whats|is|are|do|you|your|the|a|an|of|in|to|our|with|which|currently|i|my|here|votre|ihre?|dein|deine|mein|tu|su)\b/g;
export const core = (ask: string) => ask.replace(POLITE, ' ').replace(/\s+/g, ' ').trim();

/** Without examples: they name things that are not being asked. */
export const withoutExamples = (text: string) =>
  text
    .replace(/\((?:e\.?\s?g|i\.?\s?e|eg|ex|for example|such as|like|z\.?\s?b)\b[^)]*\)?/gi, ' ')
    .replace(
      /(?:\be\.\s?g\.?|\beg\.|\bi\.\s?e\.?|\bfor example\b|\bsuch as\b|\bz\.\s?B\.)[^?)]*/gi,
      ' ',
    );

/** "How did you hear about US?" ends with the company, in any case. */
const ABOUT_US = /\b(about) us\b(?=\s*(?:[?.!,;:)]|$|(?:and|or)\b))/gi;
/** "US" the country, not "us" the company; only capitals can tell, unless everything is capitals. */
function spellOut(text: string): string {
  const shouted = text === text.toUpperCase();
  return text
    .replace(ABOUT_US, '$1 us')
    .replace(/\bU\.\s?S\b\.?(?:\s?A\b\.?)?|\bUSA\b/g, 'United States')
    .replace(/\b(the|in|THE) (?:us|US)\b(?=[\s?.,)]|$)/g, '$1 United States')
    .replace(/\bUS\b/g, shouted ? 'usorus' : 'United States')
    .replace(/\bU\.\s?K\.?|\bUK\b/g, 'United Kingdom')
    .replace(/\bE\.\s?U\.|\bEU\b(?:\s?\/\s?EEA\b)?|\bEEA\b/g, 'European Union');
}

const LEGAL_FORM = /,?\s(?:inc|llc|ltd|limited|gmbh|ag|b\.?v|s\.?a|plc|corp|co)\.?$/i;
/** The company's name is not a word of the question: "Bank of Ireland" is no country. */
function withoutCompany(text: string, company: string): string {
  const name = company.trim().replace(LEGAL_FORM, '');
  if (name.length < 2) return text;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return text.replace(
    new RegExp(`(?<![\\p{L}\\d])${escaped}(?:['’]s)?(?![\\p{L}\\d])`, 'giu'),
    (found) => (/^\p{Ll}/u.test(found) ? found : 'thiscompany'),
  );
}

/** "Un-authorized", "in-eligible", "un able": one word each, which says the opposite. */
const TURNED =
  /\b(?:(un|dis|mis)\s?[-–]\s?|(in)\s?[-–]\s?(?=able|authori|elig|capab|entitled|permitted)|(un|in)\s(?=able|authori|elig|entitled|permitted|restricted|willing))/giu;

/** A text in the plain form, with the countries it names. */
export function plain(text: string, plan: AutofillPlan): { text: string; named: Named[] } {
  const home = plainWords(plan.answers.home?.city ?? '');
  const key = plainWords(spellOut(withoutCompany(text.replace(TURNED, '$1$2$3'), plan.job.company)))
    .replace(/\bthiscompany\b/g, 'COMPANY')
    .replace(/\beuropean union\b/g, 'EUROPE');
  const { named, rest } = countriesIn(key, plan.job.countries);
  const cityNamed = home === '' ? rest : ` ${rest} `.replace(` ${home} `, ' HOMECITY ').trim();
  return { text: cityNamed, named };
}

const SENTENCE_END = /(?<=[?!])\s+(?:\/\s*)?|(?<=[.:])\s+(?=\p{Lu})|\n+/u;
const FOLLOW_UP =
  /[,.;:(-]*\s*\b(?:and |or )?if (?:so|yes|applicable|any|possible|relevant)\b.*$/is;
const MORE =
  /\b(?:specify|explain|elaborate|describe|details?|list|state which|which (?:type|one|visa)|what type|why)\b/i;

/**
 * The asking sentences of a question: those with a question mark, or else the first. Empty when it
 * only follows up on another question ("If not, ...").
 */
export function asksOf(field: Field, options: string[], plan: AutofillPlan, today: Date): Ask[] {
  const whole = field.question;
  const clear = spellOut(withoutExamples(whole.replace(/[“”"]/g, ' ')));
  const sentences = clear.split(SENTENCE_END).filter((part) => /[\p{L}\d]/u.test(part));
  const asking = sentences.filter((part) => part.includes('?'));
  if (asking.length === 0) asking.push(...sentences.slice(0, 1));
  // "If so, in what capacity?" after a question asks for more, not for something else.
  const more = asking.filter((part, index) => index > 0 && /^if (?:so|yes)\b/i.test(part.trim()));
  const around = sentences.filter((part) => !asking.includes(part)).join('. ');
  return asking
    .filter((part) => !more.includes(part))
    .map((sentence) => {
      const followUp = FOLLOW_UP.test(sentence.trim().slice(3));
      const written = followUp
        ? sentence.trim().slice(0, 3) + sentence.trim().slice(3).replace(FOLLOW_UP, '')
        : sentence.trim();
      const { text, named } = plain(written, plan);
      return {
        field,
        options,
        plan,
        today,
        ask: text,
        named,
        written,
        whole,
        around: plain(around, plan).named,
        context: withoutCompany(around, plan.job.company),
        wantsMore:
          more.length > 0 || MORE.test(whole) || (followUp && /\bif (?:so|yes)\b/i.test(sentence)),
      };
    });
}

/** Every Word Of A Title Has A Capital: there it says nothing about names. */
const TITLE = /\s(?:You|To|Your|For|Willing|YOU|TO|YOUR|FOR|WILLING)\b/;
/** Whether every word is a name, or a word places are called by: "Greater Seattle Area". */
export const isPlace = (words: string, { written }: Ask) =>
  words.split(' ').every(
    (word) =>
      /^(?:COUNTRY|HOMECITY|EUROPE|area|city|bay|region|and|or|the)$/.test(word) ||
      // A word with "+" or "#" is no place.
      (!TITLE.test(written) &&
        /^[\p{L}\d]+$/u.test(word) &&
        new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'iu').exec(written)?.[0].match(/^\p{Lu}/u)),
  );

/** "If yes, ...", "If located in the US, ...": about another answer, or somebody else's case. */
const CONDITION = /^(?:if|wenn|falls|si|als) /;
const LIKELY =
  /^if (?:youd like to|(?:you (?:are |were )?)?(?:offered|selected|hired|successful)(?: the (?:role|job|position))?)(?= |$)/;
export const isConditional = (ask: string) => CONDITION.test(ask) && !LIKELY.test(ask);
/** The sentence without "If offered the role, ...". */
export const withoutOffer = (ask: string) => ask.replace(LIKELY, '').trim();
