import { findSkill } from '../modules/catalog/domain/skills/index.js';

/**
 * When a tag's `evidence` counts as the posting's own words, for the tagger scorers (score-tagger.ts).
 * Kept apart from the tagger on purpose: the scorer must not judge the tagger with the tagger's rules.
 */

/** Case and runs of whitespace never matter; NFC so "é" is one character in both texts. */
export function normalize(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Letters, digits and the marks that sit on letters (the dot of a lower-case "İ") make words. */
const WORD = /[\p{L}\p{N}\p{M}]/u;

/**
 * Scripts that put no space between words (Chinese, Japanese) or write particles onto a word with no
 * space (Korean "Linux와"). Inside them a word edge can't be seen, so it is never required.
 */
const UNSPACED = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** True when two neighbouring characters belong to one word, so a quote may not cut between them. */
function sameWord(left: string | undefined, right: string | undefined): boolean {
  if (left === undefined || right === undefined) return false;
  if (!WORD.test(left) || !WORD.test(right)) return false;
  return !UNSPACED.test(left) && !UNSPACED.test(right);
}

const lastChar = (text: string, end: number) => [...text.slice(Math.max(0, end - 2), end)].at(-1);
const firstChar = (text: string, start: number) => [...text.slice(start, start + 2)][0];

/** True when text[start, end) starts and ends on word edges: it cuts no word of `text` in two. */
function onWordEdges(text: string, start: number, end: number): boolean {
  return (
    !sameWord(lastChar(text, start), firstChar(text, start)) &&
    !sameWord(lastChar(text, end), firstChar(text, end))
  );
}

/** True when `words` (normalized) appears in `text` (normalized) at least once on word edges. */
export function hasWords(text: string, words: string): boolean {
  if (words === '') return false;
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) {
    if (onWordEdges(text, at, at + words.length)) return true;
  }
  return false;
}

/** At least 2 characters after trimming, one of them a letter or digit: "a" or ".)," decide nothing. */
export function longEnough(words: string): boolean {
  return [...words.trim()].length >= 2 && /[\p{L}\p{N}]/u.test(words);
}

const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

/** Each name's pattern, built once: the scorer checks every level word on every answer. */
const patterns = new Map<string, RegExp>();

function namePattern(name: string, plural: boolean): RegExp {
  const key = `${plural ? 's' : '1'}:${name}`;
  let pattern = patterns.get(key);
  if (pattern === undefined) {
    pattern = buildNamePattern(name, plural);
    patterns.set(key, pattern);
  }
  return pattern;
}

/**
 * A pattern for a name inside evidence. Postings split and join names freely ("New Relic" and
 * "NewRelic", "micro-services", "Co-Pilot"), so a space or hyphen of the name may be a space, a
 * hyphen or nothing, and a hyphen may sit between any two of its characters. With `plural`, a name
 * ending in a letter may take a plural ("PLCs").
 */
function buildNamePattern(name: string, plural: boolean): RegExp {
  const chars = [...normalize(name)];
  let source = '';
  chars.forEach((char, i) => {
    if (char === ' ' || char === '-') {
      source += '[ -]?';
      return;
    }
    const previous = chars[i - 1];
    if (previous !== undefined && previous !== ' ' && previous !== '-') source += '-?';
    source += char.replace(SYNTAX, '\\$&');
  });
  if (plural && /\p{L}$/u.test(chars.at(-1) ?? '')) source += '(?:e?s)?';
  return new RegExp(source, 'gu');
}

/** True when `evidence` (normalized) names `name` as whole words (see buildNamePattern). */
export function namesWord(evidence: string, name: string, plural = true): boolean {
  for (const match of evidence.matchAll(namePattern(name, plural))) {
    if (match[0] !== '' && onWordEdges(evidence, match.index, match.index + match[0].length)) {
      return true;
    }
  }
  return false;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen'];
const MORE_TEENS = ['fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
/** 0-30 in words, the range a label may hold (labels.ts). */
const NUMBER_WORDS = [
  ...ONES,
  ...TEENS,
  ...MORE_TEENS,
  'twenty',
  ...ONES.slice(1).map((one) => `twenty-${one}`),
  'thirty',
];

/** True when the evidence names `n` as digits not inside a longer number ("2015" is not 5), or as a word. */
function namesNumber(evidence: string, n: number): boolean {
  if (new RegExp(`(?<![\\d.])${n}(?!\\d)`, 'u').test(evidence)) return true;
  const word = NUMBER_WORDS[n];
  return word !== undefined && namesWord(evidence, word, false);
}

/**
 * Years evidence names the number. 0 may instead be a figure in months: LABELLING decision 6 turns
 * "3+ months" into 0 years.
 */
export function backsYears(value: unknown, evidence: string): boolean {
  if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  return namesNumber(evidence, value) || (value === 0 && namesWord(evidence, 'month'));
}

/**
 * Level words from LABELLING.md's table and decisions 7 and 9, copied here rather than taken from
 * the tagger, plus other forms of them the tune labels quote ("Internship", "SVP"). Hyphens and
 * spaces come from buildNamePattern ("Co-op", "Entry-level"), plurals never: "vs" is not V and
 * "Engineer is" is not Engineer I. The table's "Engineer I" is kept with its role word: a bare "I"
 * is the pronoun.
 */
const LEVEL_WORDS = [
  ...['intern', 'internship', 'co-op', 'trainee', 'apprentice', 'apprenticeship'],
  ...['working student', 'graduate', 'new grad', 'entry level', 'junior', 'jr', 'associate'],
  ...['externship', 'engineer i', 'developer i'],
  ...['mid', 'intermediate', 'medior', 'pleno', 'ii', 'iii'],
  ...['senior', 'sênior', 'sr', 'lead', 'architect', 'iv', 'v'],
  ...['staff', 'principal', 'distinguished', 'fellow', 'head of', 'director'],
  ...['vp', 'svp', 'evp', 'vice president'],
];

/** A years figure: a number of 1 or 2 digits not inside a longer one ("2015" is not one), or a word. */
function namesYearsFigure(evidence: string): boolean {
  if (/(?<![\d.])\d{1,2}(?!\d)/u.test(evidence)) return true;
  return NUMBER_WORDS.some((word) => namesWord(evidence, word, false));
}

/**
 * Level evidence holds a level word or a years figure, whichever level it is given for: years may
 * overrule a title word (LABELLING: "a Senior job asking 3+ years is mid"), so the word need not
 * match the value.
 */
export function backsLevel(evidence: string): boolean {
  return LEVEL_WORDS.some((word) => namesWord(evidence, word, false)) || namesYearsFigure(evidence);
}

/**
 * Skill evidence names the skill: its name or one of its aliases in the registry, ignoring case
 * (with namePattern's spacing, hyphens and plurals). A name the registry lacks must appear itself.
 */
export function backsSkill(name: string, evidence: string): boolean {
  const entry = findSkill(name);
  const names = entry ? [entry.name, ...entry.aliases] : [name];
  return names.some((each) => namesWord(evidence, each));
}
