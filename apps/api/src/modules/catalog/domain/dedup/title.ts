import { capped } from '../text.js';
import { placeNames } from './place.js';
import { phraseSet, plain, words } from './words.js';

/**
 * The most title characters read; the rest is cut. The longest real title in the 2026-11-28 fetch
 * (328,234 postings) is 246 characters.
 */
export const MAX_TITLE_CHARS = 1000;

/**
 * "R-20125", "R0000860", "(JR 5906)", "[Job-31573]", "Job ID 21761.67.14": a letter prefix is
 * required, so years stay. The separator and its spaces are one optional group: written as
 * `\s*[-_#:]?\s*`, two space runs next to each other are tried at every split of a long run.
 */
const REQ_ID = /\b(?:r|jr|job(?:\s*id)?)\s*(?:[-_#:]\s*)?\d{4,}(?:\.\d+)*/g;
/** "(m/w/d)", "f/m/d", "H/F", "(all genders)", "(gn)", "(Mensch)". */
const GENDER = /\(\s*(?:all genders|gn|mensch)\s*\)|\b[mfwdxh](?:\s*\/\s*[mfwdxh]){1,3}\b/g;
const BRACKETED = /\(([^()]*)\)|\[([^[\]]*)\]/g;
/** Two words the boards also write as one. */
const SPLIT_WORD = /\b(back|front|full|on) (end|stack|site)\b/g;
const SHORT = new Map([
  ['sr', 'senior'],
  ['jr', 'junior'],
]);
/** How you work, not which job it is. */
const WORK_MODE = phraseSet('remote|hybrid|onsite|fully|100');

/**
 * The title part of the dedup key. Drops requisition ids, gender tags, work-mode words, case,
 * accents and punctuation, and a bracketed place the posting is located in ("Backend Engineer
 * (Berlin)" in Berlin). Keeps level words (Senior, Junior, II), other bracketed text ("(EMEA)" for
 * a London posting, "(Python)") and places written without brackets ("DataOps, Brazil"). Reads at
 * most MAX_TITLE_CHARS characters.
 */
export function titleKey(title: string, locationText: string | null): string {
  const places = placeNames(locationText);
  const text = plain(capped(title, MAX_TITLE_CHARS))
    .replace(REQ_ID, ' ')
    .replace(GENDER, ' ')
    .replace(BRACKETED, (_whole, round?: string, square?: string) => {
      const inner = round ?? square ?? '';
      const named = [...placeNames(inner)];
      return named.length > 0 && named.every((place) => places.has(place)) ? ' ' : ` ${inner} `;
    })
    .replace(/\bc\+\+/g, ' cpp ')
    .replace(/\bc#/g, ' csharp ')
    .replace(/\.net\b/g, ' dotnet ')
    .replace(/&/g, ' and ');
  return words(text)
    .map((word) => SHORT.get(word) ?? word)
    .join(' ')
    .replace(SPLIT_WORD, '$1$2')
    .split(' ')
    .filter((word) => !WORK_MODE.has(word))
    .join(' ');
}
