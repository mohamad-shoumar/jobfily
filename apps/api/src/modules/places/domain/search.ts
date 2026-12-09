import type { City } from './city.js';

/** The most places one search answers. */
export const MAX_PLACES = 8;
/** The fewest letters a search needs; a shorter text answers nothing. */
export const MIN_QUERY = 2;

export interface PlaceResult {
  city: string;
  region: string | null;
  country: string;
}

/** Letters that have no accent to drop, written the way people type them without the key. */
const FOLD: Record<string, string> = {
  ł: 'l',
  ø: 'o',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
  ħ: 'h',
};
const FOLDED = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'g');

/**
 * A name as searched: lower case, accents dropped ("São" is "sao", "Łódź" is "lodz"), and anything
 * that is not a letter or a digit read as one space ("Saint-Étienne" is "saint etienne").
 */
export function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(FOLDED, (c) => FOLD[c]!)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

interface IndexedCity {
  city: City;
  /** The name and the ASCII name, normalized, each once. */
  keys: readonly string[];
}

/** The cities ready to search: names normalized once, largest population first. */
export interface CityIndex {
  readonly cities: readonly IndexedCity[];
}

export function indexCities(cities: readonly City[]): CityIndex {
  const sorted = [...cities].sort(
    (a, b) => b.population - a.population || a.name.localeCompare(b.name),
  );
  return {
    cities: sorted.map((city) => ({
      city,
      keys: [...new Set([normalizeName(city.name), normalizeName(city.asciiName)])],
    })),
  };
}

const EXACT = 0;
const STARTS = 1;
const WORD_STARTS = 2;
const NO_MATCH = 3;

/** How well a city's name matches the text: exact, starts with it, or has a word that does. */
function tierOf(keys: readonly string[], q: string): number {
  let tier = NO_MATCH;
  for (const key of keys) {
    if (key === q) return EXACT;
    if (key.startsWith(q)) tier = Math.min(tier, STARTS);
    else if (key.includes(` ${q}`)) tier = Math.min(tier, WORD_STARTS);
  }
  return tier;
}

/**
 * At most `limit` cities whose name (or ASCII name) starts with the text, or has a word that does,
 * case and accents ignored; in `country` only, when one is given. Exact names come first, then names
 * that start with the text, then the rest; each group largest population first. The same city,
 * region and country is listed once. A text under 2 letters answers nothing.
 */
export function searchCities(
  index: CityIndex,
  query: { q: string; country?: string | undefined },
  limit = MAX_PLACES,
): PlaceResult[] {
  const q = normalizeName(query.q);
  if (q.length < MIN_QUERY) return [];
  const tiers: City[][] = [[], [], []];
  for (const { city, keys } of index.cities) {
    if (query.country !== undefined && city.country !== query.country) continue;
    const tier = tierOf(keys, q);
    if (tier !== NO_MATCH) tiers[tier]!.push(city);
  }
  const seen = new Set<string>();
  const places: PlaceResult[] = [];
  for (const city of tiers.flat()) {
    const key = `${city.name}\u0000${city.region ?? ''}\u0000${city.country}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ city: city.name, region: city.region, country: city.country });
    if (places.length === limit) break;
  }
  return places;
}
