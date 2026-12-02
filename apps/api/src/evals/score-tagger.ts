import { NOT_DEVELOPER, NOT_STATED, ROLES } from '../modules/catalog/domain/taxonomy.js';
import type { PostingInput } from './contracts.js';
import { findSkill } from '../modules/catalog/domain/skills/index.js';
import { backsLevel, backsSkill, backsYears, hasWords, longEnough, normalize } from './evidence.js';
import type { TaggerLabel } from './labels.js';
import { atLeast, atMost, judge, reported, type Metric } from './score-metric.js';

/**
 * Scorers for evals 1-3 (docs/evals.md). The answer is whatever the tagger returned (`unknown`: never trusted), or
 * undefined when it threw. The one rule under every number: an empty, missing or unquoted answer is
 * never right. A tag counts only when it is well formed and its evidence is words found in the posting
 * (title, location or description), or it is `not_stated` with `evidence: null`. Anything else is "no
 * answer", which is wrong in accuracy numbers and counts as the bad case in the "at most" ones.
 */
export interface TaggerCase {
  label: TaggerLabel;
  answer: unknown;
}

/** Category targets (eval 1): a category with fewer items is shown, not judged. */
export const MIN_CATEGORY_ITEMS = 5;

const SENIOR_LEVELS: readonly unknown[] = ['senior', 'staff_plus'];

/**
 * Evidence counts only when it is whole words of the posting itself: it may not start or end inside
 * a word, so "enior" is not quoted from "Senior"; and it is at least 2 characters with a letter or
 * digit, so "a" or ".)," never counts.
 */
function quoted(evidence: unknown, input: PostingInput): boolean {
  if (typeof evidence !== 'string') return false;
  const words = normalize(evidence);
  if (!longEnough(words)) return false;
  return [input.title, input.locationText ?? '', input.descriptionText].some((field) =>
    hasWords(normalize(field), words),
  );
}

/** The tag's value when the answer is well formed, else NO_ANSWER. */
const NO_ANSWER = Symbol('no answer');

type TagKey = 'role' | 'level' | 'yearsMin' | 'arrangement' | 'countries';

/**
 * Does the quote speak to the value? Years must name the number; level must hold a level word or a
 * years figure. Role, arrangement and countries are only checked as quotes: their words vary too
 * much for a fixed list ("Software Engineering Internship/Co-op" is a role, "#LI-Hybrid" an
 * arrangement, "İstanbul" a country).
 */
function backs(key: TagKey, value: unknown, evidence: string): boolean {
  if (key === 'yearsMin') return backsYears(value, normalize(evidence));
  if (key === 'level') return backsLevel(normalize(evidence));
  return true;
}

function read(answer: unknown, key: TagKey, input: PostingInput): unknown {
  if (typeof answer !== 'object' || answer === null) return NO_ANSWER;
  const tag: unknown = (answer as Record<string, unknown>)[key];
  if (typeof tag !== 'object' || tag === null) return NO_ANSWER;
  const { value, evidence } = tag as { value?: unknown; evidence?: unknown };
  if (value === NOT_STATED) return evidence === null ? NOT_STATED : NO_ANSWER;
  if (value === undefined || value === null) return NO_ANSWER;
  if (!quoted(evidence, input)) return NO_ANSWER;
  return backs(key, value, evidence as string) ? value : NO_ANSWER;
}

function sameCountries(labelled: string[], given: unknown): boolean {
  if (!Array.isArray(given)) return false;
  const want = new Set(labelled);
  const got = new Set(given);
  return got.size === want.size && [...got].every((code) => want.has(code));
}

/**
 * Is the answer right for this tag? NO_ANSWER equals no label value, and a NOT_STATED label is met
 * only by a well-formed not_stated answer (read() turns any other not_stated into NO_ANSWER).
 */
function right(labelled: unknown, given: unknown): boolean {
  if (Array.isArray(labelled)) return sameCountries(labelled as string[], given);
  return given === labelled;
}

function rightTag(c: TaggerCase, key: TagKey) {
  return right(c.label[key].value, read(c.answer, key, c.label.input));
}

function count<T>(items: T[], test: (item: T) => boolean): number {
  return items.filter(test).length;
}

/**
 * Eval 1. Overall accuracy (>= 90%); accuracy per category (>= 80%, judged only with at least
 * MIN_CATEGORY_ITEMS items); non-developer postings kept (<= 2%): anything but a well-formed
 * not_developer answer on a not_developer posting is kept, an empty answer included.
 */
export function scoreRole(cases: TaggerCase[]): Metric[] {
  const categories: string[] = [...ROLES, NOT_DEVELOPER];
  if (cases.some((c) => c.label.role.value === NOT_STATED)) categories.push(NOT_STATED);
  const perCategory = categories.map((category) => {
    const items = cases.filter((c) => c.label.role.value === category);
    return judge(
      `role: ${category}`,
      count(items, (c) => rightTag(c, 'role')),
      items.length,
      atLeast(80),
      {
        minItems: MIN_CATEGORY_ITEMS,
      },
    );
  });
  const nonDeveloper = cases.filter((c) => c.label.role.value === NOT_DEVELOPER);
  return [
    judge(
      'role: overall',
      count(cases, (c) => rightTag(c, 'role')),
      cases.length,
      atLeast(90),
    ),
    ...perCategory,
    judge(
      'role: non-developer kept',
      count(nonDeveloper, (c) => !rightTag(c, 'role')),
      nonDeveloper.length,
      atMost(2),
    ),
  ];
}

/**
 * Eval 2, on every labelled posting (the same set as eval 1). Level (>= 85%); senior or staff+ postings tagged entry, a missing level counted as
 * entry (<= 3%); years exact over postings that state them (>= 90%); years made up over postings that
 * don't: anything but a well-formed not_stated (0); countries as a set (>= 90%); arrangement (>= 90%).
 */
export function scoreLevelYearsPlace(cases: TaggerCase[]): Metric[] {
  const senior = cases.filter((c) => SENIOR_LEVELS.includes(c.label.level.value));
  const stated = cases.filter((c) => c.label.yearsMin.value !== NOT_STATED);
  const silent = cases.filter((c) => c.label.yearsMin.value === NOT_STATED);
  const taggedEntry = (c: TaggerCase) => {
    const level = read(c.answer, 'level', c.label.input);
    return level === NO_ANSWER || level === 'entry';
  };
  return [
    judge(
      'level',
      count(cases, (c) => rightTag(c, 'level')),
      cases.length,
      atLeast(85),
    ),
    judge(
      'level: senior or staff+ tagged entry',
      count(senior, taggedEntry),
      senior.length,
      atMost(3),
    ),
    judge(
      'years: exact when stated',
      count(stated, (c) => rightTag(c, 'yearsMin')),
      stated.length,
      atLeast(90),
    ),
    judge(
      'years: made up',
      count(silent, (c) => !rightTag(c, 'yearsMin')),
      silent.length,
      atMost(0),
    ),
    judge(
      'place (countries)',
      count(cases, (c) => rightTag(c, 'countries')),
      cases.length,
      atLeast(90),
    ),
    judge(
      'arrangement',
      count(cases, (c) => rightTag(c, 'arrangement')),
      cases.length,
      atLeast(90),
    ),
  ];
}

/**
 * One name per skill: a registry alias becomes the registry's name ("spring boot" -> "spring"), so a
 * label's spelling and the tagger's answer for the same skill compare equal. A name the registry
 * doesn't know stays as written (lower case, trimmed).
 */
function canonicalSkill(name: string): string {
  const n = normalize(name);
  return n === '' ? '' : (findSkill(n)?.name ?? n);
}

/**
 * The answer's skill names that are well formed and quoted, the quote naming the skill (its name or
 * an alias, so "the" or "Docker" never backs kubernetes), plus how many entries were not.
 */
function answerSkills(answer: unknown, input: PostingInput): { names: Set<string>; bad: number } {
  const names = new Set<string>();
  let bad = 0;
  const skills: unknown =
    typeof answer === 'object' && answer !== null
      ? (answer as { skills?: unknown }).skills
      : undefined;
  if (!Array.isArray(skills)) return { names, bad };
  for (const skill of skills as unknown[]) {
    const { name, evidence } = (typeof skill === 'object' && skill !== null ? skill : {}) as {
      name?: unknown;
      evidence?: unknown;
    };
    const canonical = typeof name === 'string' ? canonicalSkill(name) : '';
    const named = canonical !== '' && quoted(evidence, input);
    if (named && backsSkill(canonical, normalize(evidence as string))) names.add(canonical);
    else bad += 1;
  }
  return { names, bad };
}

/**
 * Does a canonical name resolve to an active registry skill? Only those can ever be tagged: the
 * tagger answers with registry names, and a retired skill is never tagged again (data rule 4).
 */
function inRegistry(canonical: string): boolean {
  const entry = findSkill(canonical);
  return entry !== undefined && !entry.retired;
}

/** A label's skills as canonical names, a repeat counted once. */
function labelledSkills(label: TaggerLabel): Set<string> {
  return new Set(label.skills.map((s) => canonicalSkill(s.name)));
}

/** A labelled skill name the registry lacks, and on how many postings it is labelled. */
export interface MissingSkill {
  name: string;
  count: number;
}

/**
 * Labelled skills the registry lacks, counted per posting like recall, most frequent first (ties by
 * name). They are what to add to the registry next: until then no tagger can find them.
 */
export function missingSkills(labels: TaggerLabel[]): MissingSkill[] {
  const counts = new Map<string, number>();
  for (const l of labels) {
    for (const name of labelledSkills(l)) {
      if (!inRegistry(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([name, n]) => ({ name, count: n }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Eval 3, on every labelled posting, micro-averaged over canonical names (case and outer spaces
 * ignored, a repeat counted once). Precision (>= 95%): found / everything tagged, where a skill with no
 * quoted words is a wrong tag; recall (>= 85%): registry skills found / every labelled skill that
 * resolves to a registry skill, aliases included, since a tagger can only answer with those. Tagging
 * nothing gives precision 0 of 0, which fails: it is not 100%.
 * Registry coverage (reported, no target): labelled skills that resolve to a registry skill / every
 * labelled skill. It shows how much of what postings ask for the registry can name at all.
 */
export function scoreSkills(cases: TaggerCase[]): Metric[] {
  let found = 0;
  let tagged = 0;
  let foundKnown = 0;
  let known = 0;
  let labelled = 0;
  for (const c of cases) {
    const want = labelledSkills(c.label);
    const { names, bad } = answerSkills(c.answer, c.label.input);
    const hits = [...names].filter((name) => want.has(name));
    found += hits.length;
    tagged += names.size + bad;
    foundKnown += count(hits, inRegistry);
    known += count([...want], inRegistry);
    labelled += want.size;
  }
  return [
    judge('skills: precision', found, tagged, atLeast(95)),
    judge('skills: recall', foundKnown, known, atLeast(85)),
    reported('skills: registry coverage', known, labelled),
  ];
}

/** Evals 1, 2 and 3, in that order. */
export function scoreTagger(cases: TaggerCase[]): Metric[] {
  return [...scoreRole(cases), ...scoreLevelYearsPlace(cases), ...scoreSkills(cases)];
}
