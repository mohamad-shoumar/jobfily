import { capped } from '../text.js';
import { placeMentions, placeTowns, spelled } from './place.js';
import { MAX_SKETCH_CHARS } from './text-sketch.js';
import { plain } from './words.js';

/** Places kept per posting. A location text naming more is cut, after sorting. */
export const MAX_PLACES = 16;

/** Names kept per posting, its own places first: enough for a list of a dozen offices. */
export const MAX_NAMED_PLACES = 64;

/**
 * The longest sentence read as a list of places. Every such sentence in the eval 5 tune split is
 * under 140 characters ("This position is based in Sioux Falls, SD; Sioux Center, IA; or Omaha,
 * NE, with the preferred location determined by business needs"); a longer run is usually a
 * paragraph with no full stops, where an "or" and two place names can be far apart.
 */
export const MAX_LIST_SENTENCE_CHARS = 300;

/** Words in the longest place name read from text: "united states of america", "rio de janeiro". */
const MAX_NAME_WORDS = 4;

/** What a posting says about where it is, stored with its print (see placesTied). */
export interface OpeningPlaces {
  /** Its own places, one bare name each (place.ts placeTowns): "sioux falls", "united states". */
  places: string[];
  /**
   * Every place it names for itself: its places, every town its location text lists, and the
   * places a sentence of its text gives as alternatives to one of its places (see namedInText).
   */
  namedPlaces: string[];
}

/** A sentence ends at a newline, or at ". ", "! " or "? " after a word of 3+ letters ("St. Louis" does not end one). */
const SENTENCE_END = /\n|(?<=\p{L}{3}[.!?])\s+/u;
/**
 * Where one place of a list ends and the next begins. "or" and "and" only in lower case: "Portland,
 * OR and Seattle, WA" names Oregon, not a choice.
 */
const LIST_MARK = /[,;/|()[\]:]|\s(?:or|and|&)\s/;
const OR = /(?:^|\s)or\s/;
const NOT_WORD = /[^\p{L}\p{N}]+/u;

/** A word as written, and as a place name is spelled. */
interface Word {
  name: string;
  /** Written with a capital, as place names are: "Sioux Falls", "NYC". */
  capital: boolean;
}

/**
 * A text's words, each as place names are spelled (place.ts `spelled`). A word of three letters or
 * fewer is a place only in capitals: "US" and "CAN" are countries, "us" and "can" are words.
 */
function placeWords(text: string): Word[] {
  return text
    .split(NOT_WORD)
    .filter(Boolean)
    .map((token) => {
      const word = plain(token);
      const upper = token === token.toUpperCase();
      return {
        name: word.length > 3 || upper ? spelled(word) : word,
        capital: upper || token[0] !== token[0]!.toLowerCase(),
      };
    });
}

/** A run of words as one name: a single word is already spelled, a longer run is spelled as a whole. */
const nameOf = (list: Word[]) =>
  list.length === 1 ? list[0]!.name : spelled(list.map((word) => word.name).join(' '));

/** Every run of 1 to MAX_NAME_WORDS words, as spelled: "new york city" is "new york". */
function runs(list: Word[]): Set<string> {
  const found = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    for (let n = 1; n <= MAX_NAME_WORDS && i + n <= list.length; n++) {
      found.add(nameOf(list.slice(i, i + n)));
    }
  }
  return found;
}

/**
 * The places a sentence lists: the first and the last 1 to MAX_NAME_WORDS words of each item,
 * spelled, when every one of them is written with a capital, as a place name is. "This position is
 * based in Sioux Falls, SD; Sioux Center, IA; or Omaha" gives "falls", "sioux falls", "sioux
 * center", "omaha" and the like; "based in" is no place and is not kept.
 */
function listed(sentence: string): string[] {
  return sentence.split(LIST_MARK).flatMap((item) => {
    const list = placeWords(item);
    return [1, 2, 3, 4]
      .flatMap((n) => [list.slice(0, n), list.slice(-n)])
      .filter((run) => run.length > 0 && run.every((word) => word.capital))
      .map(nameOf);
  });
}

/**
 * Decision 14 (a): the places a posting's text gives as alternatives to one of its own places. A
 * sentence counts when it is short (MAX_LIST_SENTENCE_CHARS), says "or", and names one of the
 * posting's places: "This position may be filled out of our Lowell, MA or Boston, MA offices"
 * (tune pair-417). A list joined by "and" is where a company has offices ("working across London,
 * Paris, Barcelona, Milan, Edinburgh and Madrid", pair-354), not a choice for this role.
 */
function namedInText(places: string[], descriptionText: string): string[] {
  return capped(descriptionText, MAX_SKETCH_CHARS)
    .split(SENTENCE_END)
    .filter((sentence) => sentence.length <= MAX_LIST_SENTENCE_CHARS && OR.test(sentence))
    .filter((sentence) => {
      const named = runs(placeWords(sentence));
      return places.some((place) => named.has(place));
    })
    .flatMap(listed);
}

/** What a posting says about where it is: its places and every place it names for itself. */
export function openingPlaces(locationText: string | null, descriptionText: string): OpeningPlaces {
  const places = placeTowns(locationText).slice(0, MAX_PLACES);
  const named = new Set([
    ...places,
    ...placeMentions(locationText),
    ...namedInText(places, descriptionText),
  ]);
  return { places, namedPlaces: [...named].slice(0, MAX_NAMED_PLACES).sort() };
}

/**
 * Decision 14: two postings in different places are one role open in both only when one of them
 * names both places for itself, in its location text ("Asheville, Charlotte, ..., Raleigh") or as
 * alternatives in its text ("based in San Francisco, Seattle or New York City"). Postings that
 * share a place are not tied here: one place is the dedup key's business, and a town's branches
 * are kept apart there. A posting with no place (a bare "Remote") ties to nothing.
 */
export function placesTied(a: OpeningPlaces, b: OpeningPlaces): boolean {
  if (a.places.some((place) => b.places.includes(place))) return false;
  return [a, b].some(
    (x) =>
      a.places.some((place) => x.namedPlaces.includes(place)) &&
      b.places.some((place) => x.namedPlaces.includes(place)),
  );
}
