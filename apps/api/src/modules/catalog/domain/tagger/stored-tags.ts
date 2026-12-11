import { NOT_DEVELOPER } from '../taxonomy.js';
import type { TagSource } from './merge-tags.js';
import { notStated } from './not-stated.js';
import type { TagField } from './quote-check.js';
import type { TagPath } from './routing.js';
import { tagPosting } from './tag-posting.js';
import type { PostingTags, TaggerInput } from './types.js';

/** The code rules' version, stored with tags they made alone. Bump when a rule changes what it tags. */
export const CODE_TAGGER_VERSION = 'code-v2';

/** Tags an older version of the code rules made alone: the next fetch makes them again. */
export const fromOlderCodeRules = (version: string | null): boolean =>
  version !== null && version !== CODE_TAGGER_VERSION && /^code-v\d+$/.test(version);

/**
 * Why a posting's tags are not the model's (the CHECK list of posting_tags.ai_fallback):
 * - `model_error`: the call failed or timed out; asked again by a later backfill.
 * - `invalid_reply`: the model answered, but not in the reply schema.
 * - `over_cap`: today's spend cap was reached, so the model was not asked; the job waits for the
 *   next UTC day.
 */
export const AI_FALLBACKS = ['model_error', 'invalid_reply', 'over_cap'] as const;
export type AiFallback = (typeof AI_FALLBACKS)[number];

/** One posting's tags as stored (posting_tags), and how they were made. */
export interface StoredTags {
  /** The posting's content_hash the tags were read from. */
  contentHash: string;
  tags: PostingTags;
  /** CODE_TAGGER_VERSION, or the AI tagger's version (code rules + model + prompt). */
  taggerVersion: string;
  /** How the model read the posting; null when no model read it. */
  aiPath: TagPath | null;
  /** Per field, whether the model's checked tag, the code tag or neither was kept. */
  aiSources: Partial<Record<TagField | 'skills', TagSource>> | null;
  aiFallback: AiFallback | null;
  /** A short reason, never the prompt or the reply; set exactly when aiFallback is. */
  aiFallbackDetail: string | null;
}

/**
 * What a posting keeps of its tags. A posting that is not a developer job keeps only its role tag,
 * so its row stays small (docs/data-model.md: non-developer postings keep a small row).
 */
export function forStorage(tags: PostingTags): PostingTags {
  if (tags.role.value !== NOT_DEVELOPER) return tags;
  return {
    role: tags.role,
    level: notStated(),
    yearsMin: notStated(),
    arrangement: notStated(),
    countries: notStated(),
    skills: [],
  };
}

/** The tags the daily fetch stores for a new or changed posting: the code rules alone. */
export function codeTags(contentHash: string, input: TaggerInput): StoredTags {
  return {
    contentHash,
    tags: forStorage(tagPosting(input)),
    taggerVersion: CODE_TAGGER_VERSION,
    aiPath: null,
    aiSources: null,
    aiFallback: null,
    aiFallbackDetail: null,
  };
}

/** Every stored value in a fixed order; skills by name, since their order means nothing. */
function canonical(row: StoredTags): string {
  const { tags } = row;
  const sources = row.aiSources
    ? Object.entries(row.aiSources).sort(([a], [b]) => a.localeCompare(b))
    : null;
  return JSON.stringify([
    row.contentHash,
    row.taggerVersion,
    row.aiPath,
    sources,
    row.aiFallback,
    row.aiFallbackDetail,
    [tags.role.value, tags.role.evidence],
    [tags.level.value, tags.level.evidence],
    [tags.yearsMin.value, tags.yearsMin.evidence],
    [tags.arrangement.value, tags.arrangement.evidence],
    [tags.countries.value, tags.countries.evidence],
    [...tags.skills].sort((a, b) => a.name.localeCompare(b.name)).map((s) => [s.name, s.evidence]),
  ]);
}

/** Whether writing `b` over `a` would change nothing (data rule 3: then it is not written). */
export function sameStoredTags(a: StoredTags, b: StoredTags): boolean {
  return canonical(a) === canonical(b);
}

/** Fallbacks after which the model is asked again: the call failed, or the cap kept it from being made. */
const ASK_AGAIN: ReadonlySet<AiFallback> = new Set(['model_error', 'over_cap']);

/**
 * Whether this model and prompt already read the posting at this content hash, so a queued job (a
 * repeat, or a backfill) may skip the model. A reply that was not valid is not asked again: the same
 * prompt would likely fail the same way, and each try is paid for.
 */
export function aiPassDone(
  stored: Pick<StoredTags, 'contentHash' | 'taggerVersion' | 'aiFallback'> | null,
  contentHash: string,
  aiVersion: string,
): boolean {
  if (stored === null || stored.contentHash !== contentHash) return false;
  if (stored.taggerVersion !== aiVersion) return false;
  return stored.aiFallback === null || !ASK_AGAIN.has(stored.aiFallback);
}

/** The UTC calendar day of a moment, "YYYY-MM-DD": the spend cap's day. */
export function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** 00:00 UTC of the day after `at`: when a job deferred by the cap is run again. */
export function nextUtcDay(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1));
}
