import type { Arrangement, Level, NOT_DEVELOPER, Role, Tagged } from '../taxonomy.js';

/** What the tagger reads: the posting's own words only (board hints are not evidence). */
export interface TaggerInput {
  title: string;
  /** The board's location text as given, e.g. "Remote - EMEA"; null when the board gives none. */
  locationText: string | null;
  /** Plain text from `htmlToText`. */
  descriptionText: string;
}

/** A skill the posting names: the registry's canonical name and the words quoted from the posting. */
export interface SkillTag {
  name: string;
  evidence: string;
}

/** Every tag carries the posting's own words, or `not_stated` with `evidence: null`. Never a guess. */
export interface PostingTags {
  role: Tagged<Role | typeof NOT_DEVELOPER>;
  level: Tagged<Level>;
  /** Required years only; years that are only preferred are not_stated. */
  yearsMin: Tagged<number>;
  arrangement: Tagged<Arrangement>;
  /** ISO 3166-1 alpha-2 codes; ["*"] means open to anywhere. */
  countries: Tagged<string[]>;
  skills: SkillTag[];
}
