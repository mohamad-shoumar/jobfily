/**
 * Location parsing: a board's location text to places (city, region, ISO country), areas with no
 * country list, "anywhere" words and remote/hybrid/office words, each with its exact words.
 * Shared by the tagger, the dedup key and the shortlist; it knows nothing about any of them.
 */
export {
  MAX_LOCATION_CHARS,
  countriesOf,
  parseLocation,
  type ParsedLocation,
  type Place,
  type Span,
  type Workplace,
} from './parse-location.js';
export { cityCountry, countryByCode, countryByName, foldName, regionsByName } from './lexicon.js';
