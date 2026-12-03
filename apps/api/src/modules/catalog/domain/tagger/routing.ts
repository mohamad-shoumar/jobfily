import { NOT_DEVELOPER } from '../taxonomy.js';
import type { PostingTags } from './types.js';

/**
 * Which postings get a full model read (ADR 012). The daily fetch sees every posting on every board,
 * and most are not developer jobs, so a full read for each would cost several times what is needed.
 *
 * - The code tagger runs first, on every posting (free).
 * - A posting it calls a developer job gets a full read: the model may still say not_developer.
 * - A posting it calls not_developer gets a cheap title-only check by the model. Only a clear "not a
 *   developer job" ends there; "developer" or "unsure" goes on to a full read. This is the safety net
 *   for developer jobs the code rules miss: a job kept out of the full read here is never shown to
 *   anyone, so the check leans towards reading.
 */
export type FirstRead = 'full_read' | 'title_check';

/** The title check's answer. */
export type TitleVerdict = 'developer' | 'not_developer' | 'unsure';

/** How a posting was tagged, recorded with its tags (the CHECK list of posting_tags.ai_path). */
export const TAG_PATHS = ['full_read', 'title_check_then_full_read', 'title_check_only'] as const;
export type TagPath = (typeof TAG_PATHS)[number];

export function firstRead(code: PostingTags): FirstRead {
  return code.role.value === NOT_DEVELOPER ? 'title_check' : 'full_read';
}

export function fullReadAfterTitle(verdict: TitleVerdict): boolean {
  return verdict !== 'not_developer';
}
