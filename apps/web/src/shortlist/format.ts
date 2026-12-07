import {
  MAX_POSTED_WITHIN_DAYS,
  type ShortlistArrangement,
  type ShortlistField,
  type ShortlistLevel,
  type ShortlistReason,
  type ShortlistRole,
} from '@jobfily/shared';
import { ARRANGEMENT_NAMES, LEVEL_SHORT, ROLE_NAMES } from './form';

/** How a job's row and its reasons read: the api's values in plain words. */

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

/** A date ("2026-11-30") or timestamp as its UTC day in words: "30 Nov 2026". */
export function formatDay(value: string): string {
  const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(at.getTime())) return value;
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}

/** One reason: the filter and its value in words, and the posting's own words apart from them. */
export function reasonLine(reason: ShortlistReason): { text: string; quote: string | null } {
  const { value, quote } = reason;
  let text: string;
  switch (reason.filter) {
    case 'role':
      text = `Role: ${ROLE_NAMES[value as ShortlistRole] ?? value}`;
      break;
    case 'level':
      text = `Level: ${LEVEL_SHORT[value as ShortlistLevel] ?? value}${
        reason.tag === 'years' ? ' (from the years asked)' : ''
      }`;
      break;
    case 'place':
      text = `Place: ${
        reason.tag === 'arrangement'
          ? (ARRANGEMENT_NAMES[value as ShortlistArrangement] ?? value)
          : value === 'anywhere'
            ? 'Anywhere'
            : countriesText(value.split(',').map((c) => c.trim()))
      }`;
      break;
    case 'arrangement':
      text = `Arrangement: ${ARRANGEMENT_NAMES[value as ShortlistArrangement] ?? value}`;
      break;
    case 'posted':
      text = `Listed: ${formatDay(value)}`;
      break;
  }
  return { text, quote };
}

/** The fields the posting does not state; they never hide a job. */
export function notStatedLine(fields: ShortlistField[]): string {
  return fields.length === 0 ? '' : `The posting does not state: ${fields.join(', ')}.`;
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

/** A name inside a sentence: "Backend" reads "backend", "AI engineer" keeps its capitals. */
const inSentence = (name: string): string =>
  /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;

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

/**
 * The text cut into pieces, each quote marked where it first appears (ignoring case). Text only, so
 * the page never builds HTML from the posting. A quote that overlaps one already marked is skipped.
 */
export function highlight(text: string, quotes: string[]): Piece[] {
  const lower = text.toLowerCase();
  const spans: [number, number][] = [];
  for (const quote of quotes) {
    if (quote.trim() === '') continue;
    const at = lower.indexOf(quote.toLowerCase());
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
