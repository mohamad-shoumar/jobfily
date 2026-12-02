import { BULLET } from './years-sections.js';

/**
 * Finds the years of experience a line asks for. A number counts only when it is joined to a years
 * word, the line reads as a requirement, and none of the guards below says otherwise: being wrong by
 * saying nothing is far better than inventing a number (LABELLING, yearsMin).
 */
export interface YearsAsk {
  value: number;
  /** The posting's own words: the number through the end of its clause. */
  evidence: string;
}

const WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  twenty: 20,
};

const NUM = `(?:\\d{1,2}(?:[.,]\\d)?|${Object.keys(WORD_NUMBERS).join('|')})`;
/** "+7", "3", "fourteen (14)", "3-5+", "2 to 3", "7 à 14", "5 or more", "Three or more", "10+ combined". */
const AMOUNT = `(\\+\\s?)?(${NUM})(?:\\s*\\((\\d{1,2})\\))?\\s*\\+?(?:\\s*(?:-|–|—|to|à)\\s*${NUM}\\s*\\+?)?(?:\\s+or\\s+more)?(?:\\s+(?:combined|total))?`;

/** English years, French/Spanish/Portuguese years, Ukrainian/Russian years, Korean 년, months. */
const UNITS = [
  { kind: 'en', unit: `(years?|yrs?)(?![\\p{L}-])` },
  { kind: 'other', unit: `(ans|años?|anos?)(?!\\p{L})` },
  { kind: 'other', unit: `(роки|років|рік|року|лет|года|год)(?!\\p{L})` },
  { kind: 'other', unit: `(년)` },
  { kind: 'months', unit: `(months?)(?!\\p{L})` },
] as const;
type Kind = (typeof UNITS)[number]['kind'];

const MENTION = new RegExp(
  `(?<![\\p{L}\\p{N}.,+/])${AMOUNT}\\s*(?:${UNITS.map((u) => u.unit).join('|')})`,
  'giu',
);

/** Words that make a sentence an ask, for lines that are not list items. */
const ASK =
  /\b(?:at least|minimum|min\.|you (?:have|bring|need|possess|should have|will have)|you['’]ll have|must have|requires?|required|looking for|seeking)\b/iu;
/** A label before a number that starts its line: "Experience Level: 8+ years". */
const LINE_LABEL = /^(?:[\p{L} ()/&’'-]{0,40}:)?\s*$/u;

/** The words right before the number say it is a span of time, not an ask ("for 20 years"). */
const SPAN_BEFORE =
  /\b(?:for|past|last|next|previous|in|within|after|from|since|spent|during|vested)\s+(?:(?:the|just|over|nearly|almost|about|more than|first)\s+){0,3}$/iu;
/** The words right after the years: age, service, a time line ("1 Year:"), history. */
const NOT_EXPERIENCE_AFTER =
  /^\W{0,3}(?::|(?:of\s+)?(?:age|old|service|ago|employment|tenure)\b)/iu;
/** Softeners anywhere earlier in the sentence (decision 5). */
const SOFTENER =
  /\b(?:ideally|typically|usually|generally|normally|likely|suggested|nice to have|bonus)\b/iu;
/** Softeners only when they sit right before the number: "(preferred): 5+ years", "preferably 3 years". */
const NEAR_SOFTENER = /\b(?:preferred|preferably|desired|optional)\b/iu;
const TAIL_SOFTENER =
  /\b(?:preferred|a plus|nice to have|desirable|desired|bonus|advantage(?:ous)?)\b/iu;
/** The company speaking about itself ("TTG has more than 25 years ... our platforms"), with no ask. */
const COMPANY_VOICE = /\b(?:we|we['’](?:ve|re)|our|us)\b/iu;
const TO_CANDIDATE = /\byou/iu;
/** "If you have spent 10 or 20 years ..., this is not the role": a condition, not an ask. */
const CONDITION = /\bif\b/iu;
/** "..., urgent/walk-in care settings preferred": the sentence's last word softens it all. */
const SENTENCE_SOFTENER =
  /\b(?:preferred|a plus|desired|nice to have|an advantage|advantageous|not required)\W*$/iu;
/** A degree substitute: "OR 2+ years ... in lieu of a degree". */
const SUBSTITUTE = /\b(?:in lieu|substitut)/iu;
/** Years asked only of a higher level: "For mid-level candidates, 3+ years". */
const LEVEL_CONDITION =
  /\bfor\s+(?:\p{L}+[- ]level|junior|mid|senior|staff|principal|experienced)\s+(?:candidates?|applicants?|hires?)\b/iu;
const HIGHER_DEGREE = /\b(?:master|masters|master['’]s|ph\.?\s?d|doctorate|doctoral|msc)\b/iu;
const BACHELOR = /\b(?:bachelor|bachelors|bachelor['’]s|undergraduate|bs|ba|b\.s)\b/iu;
const EXPERIENCE_WORD = /(?:experience|expérience|experiencia|experiência|досвід|опыт|경력|경험)/iu;

const MAX_YEARS = 30;

function parseNumber(text: string): number {
  const word = WORD_NUMBERS[text.toLowerCase()];
  return word ?? Math.floor(Number(text.replace(',', '.')));
}

/** The sentence up to the number: back to the last ". ", "; ", "! " or "? ". */
function sentenceLead(line: string, at: number): string {
  const window = line.slice(Math.max(0, at - 200), at);
  const ends = [...window.matchAll(/[.!?;]\s/gu)];
  const last = ends.at(-1);
  return last === undefined ? window : window.slice(last.index + 2);
}

/** Where the text after the years word stops: the first of `stops`, or 160 characters on. */
function endAt(line: string, from: number, stops: RegExp): number {
  const rest = line.slice(from, from + 160);
  const stop = stops.exec(rest);
  return from + (stop === null ? rest.length : stop.index);
}

/** Text with any "(PostgreSQL preferred)" aside removed; a bare "(preferred)" is kept. */
function withoutAsides(text: string): string {
  return text.replace(/\(([^)]*)\)/gu, (aside, inner: string) =>
    /^\s*(?:preferred|a plus|nice to have|bonus|optional)\s*$/iu.test(inner) ? aside : '',
  );
}

function kindOf(match: RegExpMatchArray): Kind {
  // Groups 1-3 belong to AMOUNT; each unit then has one group, in UNITS order.
  const index = UNITS.findIndex((_, i) => match[4 + i] !== undefined);
  return UNITS[index]!.kind;
}

function isRequirement(line: string, match: RegExpMatchArray, value: number): boolean {
  const at = match.index!;
  const end = at + match[0].length;
  const lead = sentenceLead(line, at);
  /** The clause after the years word, asides removed: "of experience with a Master's degree". */
  const clause = withoutAsides(line.slice(end, endAt(line, end, /[,;.]/u)));
  /** The rest of the sentence, asides removed: "..., urgent/walk-in care settings preferred". */
  const rest = withoutAsides(line.slice(end, endAt(line, end, /[.!?;](?:\s|$)/u)));
  const degreeOnly = (text: string) => HIGHER_DEGREE.test(text) && !BACHELOR.test(text);

  if (value > MAX_YEARS) return false;
  if (/^(?:year|yr)$/iu.test(match[4] ?? '') && value > 1) return false;
  if (SPAN_BEFORE.test(lead) || NOT_EXPERIENCE_AFTER.test(line.slice(end, end + 40))) return false;
  if (SOFTENER.test(lead) || NEAR_SOFTENER.test(lead.slice(-25))) return false;
  if (TAIL_SOFTENER.test(clause) || SENTENCE_SOFTENER.test(rest)) return false;
  if (CONDITION.test(lead) || LEVEL_CONDITION.test(lead)) return false;
  if (SUBSTITUTE.test(lead) || SUBSTITUTE.test(clause)) return false;
  if (degreeOnly(lead) || degreeOnly(clause)) return false;
  const sentence = lead + rest;
  if (COMPANY_VOICE.test(sentence) && !ASK.test(sentence) && !TO_CANDIDATE.test(sentence)) {
    return false;
  }

  if (kindOf(match) !== 'en') return EXPERIENCE_WORD.test(clause);
  return BULLET.test(line) || LINE_LABEL.test(line.slice(0, at)) || ASK.test(lead);
}

/** Every years ask on one line, in order. */
export function yearsAsks(line: string): YearsAsk[] {
  const asks: YearsAsk[] = [];
  for (const match of line.matchAll(MENTION)) {
    const raw = match[3] ?? match[2]!;
    const value = kindOf(match) === 'months' ? 0 : parseNumber(raw);
    if (!isRequirement(line, match, value)) continue;
    const at = match.index;
    const evidence = line.slice(at, endAt(line, at + match[0].length, /[;.()]/u)).trim();
    asks.push({ value, evidence });
  }
  return asks;
}
