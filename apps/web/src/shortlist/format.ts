import {
  MAX_POSTED_WITHIN_DAYS,
  type ShortlistArrangement,
  type ShortlistLevel,
  type ShortlistRole,
} from '@jobfily/shared';
import { ARRANGEMENT_NAMES, LEVEL_SHORT, ROLE_NAMES } from './form';

/** How a job's row reads: the api's values in plain words. */

const ANYWHERE = '*';
const SHOWN_COUNTRIES = 3;

let regions: Intl.DisplayNames | null | undefined;

/** A country's English name from its two-letter code; the code itself when it has no name. */
function countryName(code: string): string {
  if (regions === undefined) {
    try {
      regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    } catch {
      regions = null;
    }
  }
  if (!/^[A-Z]{2}$/.test(code) || regions === null) return code;
  try {
    const name = regions.of(code);
    // CLDR names the user-assigned code ZZ "Unknown Region": that is no name.
    return name && name !== 'Unknown Region' ? name : code;
  } catch {
    return code;
  }
}

function countriesText(codes: string[]): string {
  if (codes.includes(ANYWHERE)) return 'Anywhere';
  const names = codes.slice(0, SHOWN_COUNTRIES).map(countryName).join(', ');
  const more = codes.length - SHOWN_COUNTRIES;
  return more > 0 ? `${names} and ${more} more` : names;
}

/** Where and how: "Hybrid · Germany, United Kingdom". Empty when the posting states neither. */
export function placeLine(countries: string[], arrangement: ShortlistArrangement | null): string {
  return [arrangement === null ? '' : ARRANGEMENT_NAMES[arrangement], countriesText(countries)]
    .filter((part) => part !== '')
    .join(' · ');
}

/** The level as stated, else the years asked for, else empty. */
export function levelLine(level: ShortlistLevel | null, yearsMin: number | null): string {
  if (level !== null) return LEVEL_SHORT[level];
  if (yearsMin === null) return '';
  return yearsMin === 0 ? 'No experience asked' : `${yearsMin}+ years`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const inWords = (day: number, month: number, year: number) => `${day} ${MONTHS[month]} ${year}`;

/**
 * A day ("2026-11-30"), or the UTC day of a timestamp, in words: "30 Nov 2026". For what is a date
 * wherever it is read, like the day a job was listed.
 */
export function formatDay(value: string): string {
  const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(at.getTime())) return value;
  return inWords(at.getUTCDate(), at.getUTCMonth(), at.getUTCFullYear());
}

/** The day something happened where the user is: "30 Nov 2026" in the browser's own time zone. */
export function formatMoment(timestamp: string): string {
  const at = new Date(timestamp);
  return inWords(at.getDate(), at.getMonth(), at.getFullYear());
}

/** The filters a list was read with (the form's, or the ones the api says it applied). */
export interface AppliedFilters {
  roles: ShortlistRole[];
  levels: ShortlistLevel[];
  countries: string[];
  remote: boolean;
  arrangements: ShortlistArrangement[];
  postedWithinDays: number;
  /** Skills only order the list; named in the sentence, never in the hints. */
  skills?: string[];
}

/**
 * No jobs: what to loosen, one line per filter that narrows the list, the date first (the usual
 * cause). Skills only order the list, so they are never named.
 */
export function loosenHints(filters: AppliedFilters): string[] {
  const hints: string[] = [];
  if (filters.postedWithinDays < MAX_POSTED_WITHIN_DAYS)
    hints.push(
      `Listed within: pick a longer time, like ${filters.postedWithinDays < 90 ? '90 days' : 'a year'}.`,
    );
  if (filters.levels.length > 0) hints.push('Levels: tick more levels, or none for every level.');
  if (filters.countries.length > 0)
    hints.push('Countries: add more countries, or leave them empty for every place.');
  else if (filters.remote)
    hints.push('Place: untick "Remote jobs too" to see on-site and hybrid jobs.');
  if (filters.arrangements.length > 0) hints.push('Arrangement: tick more arrangements, or none.');
  hints.push('Roles: tick more roles.');
  return hints;
}

/** "a", "a or b", "a, b or c". */
function orList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** A name inside a sentence: "Backend" reads "backend"; "AI engineer" and "DevOps" keep their capitals. */
const inSentence = (name: string): string =>
  /^[A-Z][a-z]+(?![A-Za-z])/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;

/**
 * The search in one sentence: "Backend jobs, mid level, remote, in Germany, listed in the last 30
 * days." Only the filters that are set are named; skills get a sentence of their own.
 */
export function searchSentence(filters: AppliedFilters): string {
  const roles = filters.roles.map((r, i) => (i === 0 ? ROLE_NAMES[r] : inSentence(ROLE_NAMES[r])));
  const parts = [`${orList(roles)} jobs`];
  if (filters.levels.length > 0)
    parts.push(`${orList(filters.levels.map((l) => LEVEL_SHORT[l].toLowerCase()))} level`);
  if (filters.arrangements.length > 0)
    parts.push(orList(filters.arrangements.map((a) => ARRANGEMENT_NAMES[a].toLowerCase())));
  if (filters.countries.length > 0)
    parts.push(
      `in ${orList(filters.countries.map(countryName))}${filters.remote ? ', or remote' : ''}`,
    );
  else parts.push(filters.remote ? 'remote anywhere' : 'anywhere');
  const days = filters.postedWithinDays;
  parts.push(`listed in the last ${days === 1 ? 'day' : `${days} days`}`);
  const sentence = `${parts.join(', ')}.`;
  const skills = filters.skills ?? [];
  return skills.length === 0 ? sentence : `${sentence} Jobs naming ${orList(skills)} come first.`;
}

/** A piece of text, marked when it is one of the quotes behind the job's tags. */
export interface Piece {
  text: string;
  mark: boolean;
}

/** A letter or digit of a script that writes words apart: next to one, a quote is part of a word. */
const IN_WORD = /[\p{Lu}\p{Ll}\p{N}]/u;
/** Up to this many characters, a quote matches only as written: "Go" is not "go". */
const SHORT_QUOTE = 3;

/** Where the quote first stands as words of its own, or -1: not "Go" in "good", nor "C" in "C++". */
function indexOfWords(text: string, quote: string): number {
  const pattern = quote.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const flags = quote.length > SHORT_QUOTE ? 'giu' : 'gu';
  for (const { index } of text.matchAll(new RegExp(pattern, flags))) {
    const before = text[index - 1] ?? '';
    const after = text[index + quote.length] ?? '';
    if (IN_WORD.test(quote[0]!) && IN_WORD.test(before)) continue;
    if (IN_WORD.test(quote.at(-1)!) && (IN_WORD.test(after) || /[+#]/.test(after))) continue;
    return index;
  }
  return -1;
}

/**
 * The text cut into pieces, each quote marked where it first appears as whole words (ignoring case,
 * unless it is short). Text only, so the page never builds HTML from the posting. A quote that
 * overlaps one already marked is skipped.
 */
export function highlight(text: string, quotes: string[]): Piece[] {
  const spans: [number, number][] = [];
  for (const quote of quotes) {
    if (quote.trim() === '') continue;
    const at = indexOfWords(text, quote);
    if (at < 0) continue;
    const end = at + quote.length;
    if (spans.some(([s, e]) => at < e && end > s)) continue;
    spans.push([at, end]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const pieces: Piece[] = [];
  let from = 0;
  for (const [start, end] of spans) {
    if (start > from) pieces.push({ text: text.slice(from, start), mark: false });
    pieces.push({ text: text.slice(start, end), mark: true });
    from = end;
  }
  if (from < text.length || pieces.length === 0)
    pieces.push({ text: text.slice(from), mark: false });
  return pieces;
}
