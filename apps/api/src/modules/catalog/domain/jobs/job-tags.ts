import { findSkill, toSkillBits } from '../skills/index.js';
import type { StoredTags } from '../tagger/stored-tags.js';
import type { PostingTags } from '../tagger/types.js';
import {
  type Arrangement,
  type Level,
  NOT_DEVELOPER,
  NOT_STATED,
  type Role,
  type Tagged,
} from '../taxonomy.js';

/**
 * The posting's words behind each tag, one key per tag, skills as {name: words}: the shape
 * `posting_tags.evidence` and `jobs.evidence` share. Null means "not stated".
 */
export interface TagEvidence {
  role: string | null;
  level: string | null;
  yearsMin: string | null;
  arrangement: string | null;
  countries: string | null;
  skills: Record<string, string>;
}

export function tagEvidence(tags: PostingTags): TagEvidence {
  return {
    role: tags.role.evidence,
    level: tags.level.evidence,
    yearsMin: tags.yearsMin.evidence,
    arrangement: tags.arrangement.evidence,
    countries: tags.countries.evidence,
    skills: Object.fromEntries(tags.skills.map((s) => [s.name, s.evidence])),
  };
}

/** A job's tag columns. Null and [] mean "not stated", as in posting_tags. */
export interface JobTags {
  role: Role;
  level: Level | null;
  yearsMin: number | null;
  arrangement: Arrangement | null;
  countries: string[];
  /** Canonical names of active skills; `skillBits` is written from these alone. */
  skills: string[];
  /** 320 characters of '0'/'1' (data rule 4). */
  skillBits: string;
  evidence: TagEvidence;
  taggerVersion: string;
}

const valueOf = <T>(tag: Tagged<T>): T | null => (tag.value === NOT_STATED ? null : tag.value);

/**
 * A job's tags, copied whole from its lead posting's stored tags (see leadPosting): every value, the
 * words behind it and the tagger version that made them, so the job never mixes postings. Skills the
 * registry no longer knows, or has retired, are left out of the names, the bits and the words alike.
 * Null when the posting is not a developer job, or its role is not stated: a job never gets a role
 * the posting does not give.
 */
export function jobTags(stored: Pick<StoredTags, 'tags' | 'taggerVersion'>): JobTags | null {
  const { tags } = stored;
  const role = tags.role.value;
  if (role === NOT_DEVELOPER || role === NOT_STATED) return null;
  const skills = new Map<string, string>();
  for (const skill of tags.skills) {
    const entry = findSkill(skill.name);
    if (entry !== undefined && !entry.retired && !skills.has(entry.name)) {
      skills.set(entry.name, skill.evidence);
    }
  }
  const names = [...skills.keys()];
  return {
    role,
    level: valueOf(tags.level),
    yearsMin: valueOf(tags.yearsMin),
    arrangement: valueOf(tags.arrangement),
    countries: valueOf(tags.countries) ?? [],
    skills: names,
    skillBits: toSkillBits(names),
    evidence: { ...tagEvidence(tags), skills: Object.fromEntries(skills) },
    taggerVersion: stored.taggerVersion,
  };
}
