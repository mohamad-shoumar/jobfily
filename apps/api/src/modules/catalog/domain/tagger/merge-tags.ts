import { findSkill } from '../skills/index.js';
import {
  type Arrangement,
  type Level,
  NOT_STATED,
  type NotStated,
  type Tagged,
} from '../taxonomy.js';
import { RANK, titleLevel } from './level-words.js';
import { notStated } from './not-stated.js';
import { checkSkill, checkTag, type TagField } from './quote-check.js';
import type { RoleValue } from './role-rules.js';
import type { PostingTags, SkillTag, TaggerInput } from './types.js';

/**
 * One tag as a model proposed it, after the reply schema: the value is one of the closed values (or
 * not_stated) and the quote is a string or null. The quote is not checked yet: that is mergeTags.
 */
export interface ModelTag<T> {
  value: T | NotStated;
  quote: string | null;
}

/** A model's reading of one posting. A field is null when the reply lacked it or got it wrong. */
export interface ModelTags {
  role: ModelTag<RoleValue> | null;
  level: ModelTag<Level> | null;
  yearsMin: ModelTag<number> | null;
  arrangement: ModelTag<Arrangement> | null;
  countries: ModelTag<string[]> | null;
  /** null when the reply had no usable skills list (an empty list is an answer: no skills). */
  skills: { name: string; quote: string }[] | null;
}

/** Where a stored tag came from: the model's checked tag, the code tagger's, or neither. */
export type TagSource = 'model' | 'code' | 'not_stated';

export interface MergedTags {
  tags: PostingTags;
  sources: Record<TagField | 'skills', TagSource>;
}

function fromModel<T>(tag: ModelTag<T> | null): Tagged<T> | null {
  if (tag === null) return null;
  // The model's "not stated" needs no quote; any quote it sent with it is dropped.
  return tag.value === NOT_STATED ? notStated() : { value: tag.value, evidence: tag.quote };
}

/**
 * Fields where the model's not_stated is only silence: a code tag that passes the quote check takes
 * its place. On the tune set the model sometimes leaves out arrangement words that are there ("We
 * operate a hybrid working model") and leaves bare well-known cities unplaced ("San Francisco"); where
 * it did, the code tag was right far more often than not (counts in evals/tagger/README.md). Years and
 * level keep the model's not_stated: there the same rule also brought in years the posting does not
 * require, and a made-up year is the one error with a target of zero.
 */
const SILENCE_GIVES_WAY: ReadonlySet<TagField> = new Set(['arrangement', 'countries']);

function pick<T>(
  field: TagField,
  input: TaggerInput,
  model: ModelTag<T> | null,
  code: Tagged<T> | null,
): { tag: Tagged<T>; source: TagSource } {
  const proposed = fromModel(model);
  if (proposed !== null && checkTag(field, proposed, input)) {
    const silent = proposed.value === NOT_STATED;
    if (silent && SILENCE_GIVES_WAY.has(field) && code !== null && code.value !== NOT_STATED) {
      if (checkTag(field, code, input)) return { tag: code, source: 'code' };
    }
    return { tag: proposed, source: 'model' };
  }
  if (code !== null && checkTag(field, code, input)) return { tag: code, source: 'code' };
  return { tag: notStated(), source: 'not_stated' };
}

/** The title has the last word over a lower level, as in tagLevel: "Tech Lead" is never mid. */
function atLeastTitle(
  input: TaggerInput,
  picked: { tag: Tagged<Level>; source: TagSource },
): { tag: Tagged<Level>; source: TagSource } {
  const title = titleLevel(input.title);
  if (title === null || picked.tag.value === NOT_STATED) return picked;
  if (RANK[picked.tag.value] >= RANK[title.level]) return picked;
  return { tag: { value: title.level, evidence: title.evidence }, source: 'code' };
}

/**
 * The model's skills under their registry names, each kept only when its quote is found in the
 * posting and names it. A name the registry lacks is dropped: skills are stored as registry bits
 * (data rule 4), and a retired skill is never tagged again. A repeat keeps its first quote.
 */
function modelSkills(input: TaggerInput, skills: { name: string; quote: string }[]): SkillTag[] {
  const kept = new Map<string, SkillTag>();
  for (const { name, quote } of skills) {
    const entry = findSkill(name.trim());
    if (entry === undefined || entry.retired || kept.has(entry.name)) continue;
    if (checkSkill(entry.name, quote, input)) {
      kept.set(entry.name, { name: entry.name, evidence: quote });
    }
  }
  return [...kept.values()];
}

/**
 * The stored tags for one posting from a model's reading (ADR 012). The rule, field by field:
 * 1. the model's tag, when its quote passes the quote check (quote-check.ts), or it is not_stated
 *    (except arrangement and countries: there a not_stated gives way to a code tag that passes the
 *    check);
 * 2. else the code tagger's tag for that field, when it passes the same check;
 * 3. else not_stated.
 * A level below the one the title states is replaced by the title's.
 * Falling back to the code tag rather than straight to not_stated, because role is never
 * not_stated (evals/LABELLING.md) and the code tag is itself quoted and checked: a failed model quote
 * says the model is wrong there, not that the posting is silent. `code` is null to see the model on
 * its own (the "ai-only" eval). Skills are checked one by one and a failed one is dropped; only a
 * reply with no usable skills list falls back to the code skills.
 */
export function mergeTags(
  input: TaggerInput,
  model: ModelTags,
  code: PostingTags | null,
): MergedTags {
  const role = pick('role', input, model.role, code?.role ?? null);
  const level = atLeastTitle(input, pick('level', input, model.level, code?.level ?? null));
  const yearsMin = pick('yearsMin', input, model.yearsMin, code?.yearsMin ?? null);
  const arrangement = pick('arrangement', input, model.arrangement, code?.arrangement ?? null);
  const countries = pick('countries', input, model.countries, code?.countries ?? null);
  let skills: SkillTag[];
  let skillsSource: TagSource;
  if (model.skills !== null) {
    skills = modelSkills(input, model.skills);
    skillsSource = 'model';
  } else if (code !== null) {
    skills = code.skills.filter((s) => checkSkill(s.name, s.evidence, input));
    skillsSource = 'code';
  } else {
    skills = [];
    skillsSource = 'not_stated';
  }
  return {
    tags: {
      role: role.tag,
      level: level.tag,
      yearsMin: yearsMin.tag,
      arrangement: arrangement.tag,
      countries: countries.tag,
      skills,
    },
    sources: {
      role: role.source,
      level: level.source,
      yearsMin: yearsMin.source,
      arrangement: arrangement.source,
      countries: countries.source,
      skills: skillsSource,
    },
  };
}
