import { createHash } from 'node:crypto';
import type { ParsedPosting } from './posting.js';

/** Bump when the fields or the normalizing below change: every stored hash then differs once. */
const VERSION = 'v1';

/** Runs of whitespace (newlines and NBSP included) count as one space, so re-wrapped text is not a change. */
function words(text: string | null): string | null {
  return text === null ? null : text.replace(/\s+/g, ' ').trim();
}

/**
 * The "posting changed" signal (data rule 3): a posting is rewritten and tagged again only when this
 * differs from the stored one. It covers what the tagger reads (title, location text, description)
 * and what the posting row or its job keeps (url, posted date). Board hints are left out: they are
 * not evidence and are not stored.
 */
export function contentHash(posting: ParsedPosting): string {
  // JSON of an array keeps field boundaries, so text cannot move from one field to the next unseen.
  const fields = JSON.stringify([
    words(posting.title),
    words(posting.locationText),
    words(posting.descriptionText),
    posting.url,
    posting.postedAt?.toISOString() ?? null,
  ]);
  return `${VERSION}:${createHash('sha256').update(fields).digest('hex')}`;
}
