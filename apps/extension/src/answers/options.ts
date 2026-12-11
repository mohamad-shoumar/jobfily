import { questionKey } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { plain, saysOnly, withoutExamples, wordSet, type Ask } from './wording';

/** Choosing among the form's own options. An answer is an option word for word, or nothing. */

export const text = (value: string | null | undefined): Answer | null =>
  value?.trim() ? { kind: 'text', text: value.trim().replace(/\s+/g, ' ') } : null;

export const isText = (ask: Ask) => ask.field.kind === 'text' || ask.field.kind === 'long_text';
export const isChoice = (ask: Ask) =>
  ask.field.kind === 'choice' || ask.field.kind === 'multi_choice' || ask.field.kind === 'yes_no';

/** The one option that fits; nothing when none or several do. */
export function only(options: string[], fits: (option: string) => boolean): Answer | null {
  const found = options.filter(fits);
  return found.length === 1 ? { kind: 'options', options: found } : null;
}

export const byName = (options: string[], name: string): Answer | null =>
  only(options, (option) => questionKey(option) === questionKey(name));

const DECLINES =
  /\b(?:prefer|rather|choose|wish|want|opt) not\b|\b(?:not|dont) (?:wish|want|prefer|like) to\b|\bprefer to not\b|\bdeclines?\b|\bkeine angabe\b|\b(?:mochte|will) (?:ich )?(?:\w+ )?nicht\b|\bprefiero no\b|\bprefere ne pas\b|\bne souhaite pas\b|\bliever niet\b|\bpreferisco non\b|\bprefiro nao\b/;
/** "Prefer not to say", in the form's own words. "Other" and "I prefer to self-describe" are not. */
export const isDecline = (option: string) => DECLINES.test(questionKey(option));
export const decline = (options: string[]) => only(options, isDecline);

/**
 * An option that answers yes or no, and what it adds. The word is the answer only when it stands on its
 * own: "No, I need a visa", but not "No right to work" or "Non-EU citizen".
 */
const ANSWER =
  /^\s*(?:(yes|ja|oui|s[ií]|sim|y)|(no|nein|non|nee|n[aã]o|n))(?:\s*$|\s*[,.;:!(–—]|\s+[-/]|\s+(?=(?:i|i['’]\w+|we|because|but)\b))\s*/i;
export function answerWord(option: string): { says: boolean | null; rest: string } {
  const found = option.match(ANSWER);
  return found
    ? { says: found[1] !== undefined, rest: option.slice(found[0].length) }
    : { says: null, rest: option };
}
/** How an option answers: yes, no, or neither. */
export const lead = (option: string) => answerWord(option).says;

const NEGATIONS = new Set(['not', 'dont', 'no', 'cannot', 'cant', 'any', 'im', 'id', 'there']);

/** What may follow each part: the next, and "asides": "require, or will require, sponsorship". */
const ASIDE = /,\s*((?:and|or|now|currently)\b[^,]{0,40}),/gi;
const PART_ENDS = /,(?!\s*or\b)|[;:!?()[\]|–—]+|(?<=\p{Ll}{2})\.(?=\s|$)|\s-+\s|\s-|-\s/iu;
/**
 * The parts of an option that each say something: "I need sponsorship, I have a visa" says two things,
 * and is so only when both are. `words` are those that join two as well: "and", "with", "as".
 */
export const partsOf = (option: string, words?: RegExp): string[] =>
  option
    .replace(ASIDE, ' $1 ')
    .split(PART_ENDS)
    .flatMap((part) => (words ? part.split(words) : [part]))
    .map((part) => part.trim())
    .filter((part) => /[\p{L}\d]/u.test(part));

const WHICH = /^(?:in |from |to |for |at )?(?:which|what|where|who|when|why|how)\b/;

/**
 * Yes or no. Among options, the only one that starts so, when every other option is the opposite or a
 * refusal, and it only repeats the question: `words` are other ways to say that, never how much, how
 * often or which. A lone box is ticked or not.
 */
export function yesNo(ask: Ask, value: boolean | null, words: Set<string>): Answer | null {
  if (value === null) return null;
  const { options, field } = ask;
  // "Which country ...?" has no yes or no.
  if (!options.length && WHICH.test(ask.ask)) return null;
  if (isText(ask)) return ask.wantsMore && value ? null : text(value ? 'Yes' : 'No');
  if (!isChoice(ask)) return null;
  if (options.length === 0)
    return field.kind === 'yes_no' ? { kind: 'checked', checked: value } : null;
  if (options.some((option) => lead(option) === null && !isDecline(option))) return null;
  const asked = new Set([...words, ...ask.ask.split(' '), ...(value ? [] : NEGATIONS)]);
  const chosen = only(options, (option) => lead(option) === value);
  return chosen?.kind === 'options' &&
    saysOnly(plain(withoutExamples(answerWord(chosen.options[0]!).rest), ask.plan).text, asked)
    ? chosen
    : null;
}

/** A number range an option states, in any unit: "5-8", "8+", "under 50k", "<1". */
export interface Band {
  low: number;
  high: number;
}
const NUMBER = /\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?\s?k?\b/gi;
const toNumber = (written: string) => {
  const thousands = /k$/i.test(written.trim());
  const digits = written.replace(/[\sk]/gi, '').replace(/[.,](?=\d{3}(?!\d))/g, '');
  return Number(digits.replace(',', '.')) * (thousands ? 1000 : 1);
};
const RANGE =
  wordSet(`under less than below fewer up to within or more max maximum over above and at
  least between from min minimum k gbp usd eur cad aud chf inr pln sek nok dkk nzd sgd`);
/** Null when it says anything the range words and `words` do not: "5+ years with Python". */
export function bandOf(option: string, words: Set<string>): Band | null {
  const said = questionKey(option.replace(NUMBER, ' ').replace(/[£$€+<>~]/g, ' ')).split(' ');
  if (!said.every((word) => word === '' || RANGE.has(word) || words.has(word))) return null;
  const numbers = (option.match(NUMBER) ?? []).map(toNumber);
  const [low, high] = numbers;
  if (low === undefined || numbers.length > 2 || numbers.some(Number.isNaN)) return null;
  if (high !== undefined) {
    const scaled = low < 1000 && high >= 1000 && /k\b/i.test(option) ? low * 1000 : low;
    return scaled <= high ? { low: scaled, high } : null;
  }
  if (/<|\b(?:under|less than|below|fewer than)\b/i.test(option))
    return { low: 0, high: low - 0.01 };
  if (/\b(?:up to|within|or less|or fewer|max(?:imum)?)\b/i.test(option))
    return { low: 0, high: low };
  if (/>|\b(?:over|more than|above)\b/i.test(option)) return { low: low + 0.01, high: Infinity };
  if (/\+|\b(?:or more|and above|or above|at least)\b/i.test(option))
    return { low, high: Infinity };
  return { low, high: low };
}
