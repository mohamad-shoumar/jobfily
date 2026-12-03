import type { TaggerInput } from '../tagger/types.js';

/** `jobs.excerpt` holds at most this many characters (a CHECK in migration 0002). */
export const EXCERPT_MAX_CHARS = 280;

/** A cut shorter than this would drop too much: the cut then goes inside the last word instead. */
const MIN_WORD_CUT = EXCERPT_MAX_CHARS - 80;

/**
 * The short text a job list shows: the description on one line, cut at a word boundary to fit
 * EXCERPT_MAX_CHARS characters with an ellipsis. Characters are counted as Postgres counts them
 * (code points), so an emoji is one. Null for a blank description.
 */
export function excerptOf(description: string): string | null {
  const flat = description.replace(/\s+/g, ' ').trim();
  if (flat === '') return null;
  const chars = Array.from(flat);
  if (chars.length <= EXCERPT_MAX_CHARS) return flat;
  const room = chars.slice(0, EXCERPT_MAX_CHARS - 1);
  // A space right after the room means the last word in it is whole.
  const space = chars[room.length] === ' ' ? room.length : room.lastIndexOf(' ');
  const kept = space >= MIN_WORD_CUT ? room.slice(0, space) : room;
  return `${kept.join('').trimEnd()}…`;
}

/** What a job keeps of the posting text in hand: the title as posted, the description and its excerpt. */
export interface JobText {
  title: string;
  /** Null for a blank description. Deleted when the job closes (the retention rule). */
  description: string | null;
  excerpt: string | null;
}

export function jobText(input: TaggerInput): JobText {
  const blank = input.descriptionText.trim() === '';
  return {
    title: input.title,
    description: blank ? null : input.descriptionText,
    excerpt: excerptOf(input.descriptionText),
  };
}
