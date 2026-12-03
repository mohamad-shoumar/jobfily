import type { StoredTags } from '../tagger/stored-tags.js';

/** A posting of one job, as the lead rule reads it. */
export interface LeadCandidate {
  postingId: string;
  /** When the posting's tags were last written (posting_tags.tagged_at). */
  taggedAt: Date;
  aiPath: StoredTags['aiPath'];
  aiFallback: StoredTags['aiFallback'];
}

/**
 * Whether the posting's stored tags are the model's checked reading. A fallback (the call failed,
 * the reply was not valid, or the cap was reached) keeps the code tags, even though the AI tagger
 * wrote the row and stamped its own version on it, so only a model path with no fallback counts.
 */
export function modelRead(tags: Pick<LeadCandidate, 'aiPath' | 'aiFallback'>): boolean {
  return tags.aiPath !== null && tags.aiFallback === null;
}

/**
 * The posting a job takes all its tags from (data rule 2: one job, several postings). Every tag, its
 * words and the tagger version come from this one posting, never mixed across postings:
 * 1. a posting the model read beats one with code tags only;
 * 2. then the one tagged last (its board changed it most recently, or the model read it last);
 * 3. then the lowest posting id, so the order the postings come in never matters.
 */
export function leadPosting<T extends LeadCandidate>(postings: readonly T[]): T | null {
  let lead: T | null = null;
  for (const posting of postings) {
    if (lead === null || before(posting, lead)) lead = posting;
  }
  return lead;
}

function before(a: LeadCandidate, b: LeadCandidate): boolean {
  const aRead = modelRead(a);
  if (aRead !== modelRead(b)) return aRead;
  const at = a.taggedAt.getTime() - b.taggedAt.getTime();
  if (at !== 0) return at > 0;
  // Posting ids are bigints sent as strings: compared as numbers, never as text ("9" < "10").
  return BigInt(a.postingId) < BigInt(b.postingId);
}
