import { companyKey } from './company.js';
import { dedupKey } from './dedup-key.js';
import { openingPlaces, placesTied } from './place-ties.js';
import { requisitionIds } from './requisition.js';
import { sketchSimilarity, textSketch } from './text-sketch.js';

/** A posting as the pair rule reads it. `board` names the board it is listed on (an id, or ats/slug). */
export interface OpeningInput {
  company: string;
  board: string;
  title: string;
  locationText: string | null;
  descriptionText: string;
}

/**
 * What the pair rule compares, small and fixed in size, so it is worked out once per posting and
 * stored: a fetch never compares full texts against many jobs.
 */
export interface OpeningPrint {
  /** company|title|place, see dedup-key.ts. */
  key: string;
  board: string;
  /** textSketch of the description: at most SKETCH_SIZE numbers. */
  sketch: number[];
  /** The posting's requisition numbers, each as "company|id", so only one company's ids can meet. */
  requisitions: string[];
  /** Its own places, one bare name each (place-ties.ts). */
  places: string[];
  /** Every place it names for itself: its places, its location text's towns, alternatives in its text. */
  namedPlaces: string[];
}

/**
 * One board, one key: the two postings are one opening only when one copies the other's text.
 * Eval 5 tune split, as the sketches measure it: every one-board pair labelled one opening is an
 * exact copy (1.000); the most alike one-board pair of two openings is MongoDB's two "Senior
 * Solutions Architect" postings in Paris (0.941). 0.98 is 0.039 above that and 0.020 below a copy,
 * leaning to the side of a wrong merge, which hides a job and has the tighter target; the sketch's
 * own error at 0.95 is about 0.01.
 */
export const ONE_BOARD_MIN_SIMILARITY = 0.98;

/**
 * Two boards, one key: a company's postings of one opening on two boards share some of their text,
 * since each board is written from the same job ad, but not all (Kalshi's Greenhouse and Ashby
 * boards word their ads apart). Eval 5 tune split, as the sketches measure it: the lowest two-board
 * pair labelled one opening is Kalshi's "Site Reliability Engineer" (0.209); two companies both
 * named Flex share no text at all (0.000). 0.1 is 0.109 below the one and 0.100 above the other.
 * Kalshi's two "Software Engineer, Growth" openings share 0.279 of their text, as much as its true
 * pairs do: text cannot tell them apart, and that one wrong merge is within eval 5's budget.
 */
export const TWO_BOARDS_MIN_SIMILARITY = 0.1;

export function openingPrint(input: OpeningInput): OpeningPrint {
  const company = companyKey(input.company);
  return {
    key: dedupKey(input),
    board: input.board,
    sketch: textSketch(input.descriptionText),
    // A company with no name has no scope for its ids: two unnamed companies are not one.
    requisitions:
      company === ''
        ? []
        : requisitionIds(input.title, input.descriptionText).map((id) => `${company}|${id}`),
    ...openingPlaces(input.locationText, input.descriptionText),
  };
}

/** The company part of a dedup key: everything before the first "|" (a company key has none). */
export function companyOfKey(key: string): string {
  const bar = key.indexOf('|');
  return bar === -1 ? key : key.slice(0, bar);
}

/** The company and title parts of a dedup key: everything before its last "|" ("acme|backend engineer"). */
export function openingTitleOfKey(key: string): string {
  const bar = key.lastIndexOf('|');
  return bar === -1 ? key : key.slice(0, bar);
}

/** The company part of a print's key. */
export function companyOf(print: OpeningPrint): string {
  return companyOfKey(print.key);
}

/** How much text the two postings share, 0 to 1 (see sketchSimilarity). */
export function openingSimilarity(a: OpeningPrint, b: OpeningPrint): number {
  return sketchSimilarity(a.sketch, b.sketch);
}

/**
 * The two postings are weighed as one place: they have one dedup key, or one named company and
 * title in two places that one of them names as its own (decision 14 (a), place-ties.ts). Two
 * places with nothing tying them stay two openings, even with identical text.
 */
export function onePlace(a: OpeningPrint, b: OpeningPrint): boolean {
  if (a.key === b.key) return true;
  return (
    companyOf(a) !== '' && openingTitleOfKey(a.key) === openingTitleOfKey(b.key) && placesTied(a, b)
  );
}

/**
 * The pair rule (data rule 2, eval 5): two postings are one opening when
 * - they are weighed as one place (onePlace: one dedup key, or one title in places one of them
 *   names as alternatives) and have a re-post's text: near-identical on one board, or in two
 *   places on any board (ONE_BOARD_MIN_SIMILARITY); some of it shared across two boards with one
 *   key (TWO_BOARDS_MIN_SIMILARITY); or
 * - one company states one requisition number in both, whatever their titles or places say.
 * Not transitive: A and B, and B and C, may each be one opening while A and C are not. The attach
 * step says which job such a posting joins (attach-jobs.ts, ADR 013).
 */
export function sameOpening(a: OpeningPrint, b: OpeningPrint): boolean {
  if (a.requisitions.some((id) => b.requisitions.includes(id))) return true;
  if (!onePlace(a, b)) return false;
  // Tied places need a copy on any board: no tune pair shows one opening in two places on two
  // boards, and Filevine's two openings, tied by an "or" list, share 0.19 of their text.
  const copy = a.board === b.board || a.key !== b.key;
  return openingSimilarity(a, b) >= (copy ? ONE_BOARD_MIN_SIMILARITY : TWO_BOARDS_MIN_SIMILARITY);
}
