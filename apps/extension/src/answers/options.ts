import { questionKey } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { plain, saysOnly, withoutExamples, type Ask } from './wording';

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

const YES = /^(?:yes|ja|oui|si|sim|y)(?= |$)/;
const NO = /^(?:no|nein|non|nee|nao|n)(?= |$)/;
/** How an option starts: yes, no, or neither. */
export function lead(option: string): boolean | null {
  const key = questionKey(option);
  if (YES.test(key)) return true;
  return NO.test(key) ? false : null;
}
/** What an option says after its yes or no. */
const body = (option: string, ask: Ask) =>
  plain(withoutExamples(option), ask.plan).text.replace(YES, '').replace(NO, '').trim();

const NEGATIONS = new Set(['not', 'dont', 'no', 'cannot', 'cant', 'any', 'im', 'id', 'there']);

/**
 * Yes or no. Among options, the only one that starts so, when every other option is the opposite or a
 * refusal, and it adds nothing the topic's `words` do not cover. A lone box is ticked or not.
 */
export function yesNo(ask: Ask, value: boolean | null, words: Set<string>): Answer | null {
  if (value === null) return null;
  const { options, field } = ask;
  if (isText(ask)) return ask.wantsMore && value ? null : text(value ? 'Yes' : 'No');
  if (!isChoice(ask)) return null;
  if (options.length === 0)
    return field.kind === 'yes_no' ? { kind: 'checked', checked: value } : null;
  if (options.some((option) => lead(option) === null && !isDecline(option))) return null;
  const asked = new Set([...words, ...ask.ask.split(' '), ...(value ? [] : NEGATIONS)]);
  const chosen = only(options, (option) => lead(option) === value);
  return chosen?.kind === 'options' && saysOnly(body(chosen.options[0]!, ask), asked)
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
export function bandOf(option: string): Band | null {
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
