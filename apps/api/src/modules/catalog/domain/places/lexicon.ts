import { CITY_NAMES } from './cities.data.js';
import { COUNTRY_CODE_ALIASES, COUNTRY_NAMES } from './countries.data.js';
import { REGION_NAMES } from './regions.data.js';

/**
 * A name as the tables store it: accents, case, dots and hyphens don't matter, so "İstanbul",
 * "U.S." and "Tel-Aviv" find "Istanbul", "US" and "Tel Aviv".
 */
export function foldName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[.]/g, '')
    .replace(/[’`]/g, "'")
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "CODE name|name" lines of a table, each name folded; the first line naming a key keeps it. */
function readTable(table: string): Map<string, string[]> {
  const byName = new Map<string, string[]>();
  for (const line of table.split('\n')) {
    const space = line.indexOf(' ');
    if (space < 0) continue;
    const code = line.slice(0, space);
    for (const name of line.slice(space + 1).split('|')) {
      const key = foldName(name);
      const codes = byName.get(key) ?? [];
      if (!codes.includes(code)) codes.push(code);
      byName.set(key, codes);
    }
  }
  return byName;
}

const COUNTRIES = readTable(COUNTRY_NAMES);
const REGIONS = readTable(REGION_NAMES);
const CITIES = readTable(CITY_NAMES);

/** Every ISO code in the country table, plus the extra codes boards write ("UK"). */
const COUNTRY_CODES = new Map<string, string>();
for (const codes of COUNTRIES.values()) COUNTRY_CODES.set(codes[0]!, codes[0]!);
for (const pair of COUNTRY_CODE_ALIASES.split('\n')) {
  const [alias, code] = pair.split(' ');
  if (alias && code) COUNTRY_CODES.set(alias, code);
}

/** Folded names, "|" between them: one literal, so the list is data. */
function words(list: string): Set<string> {
  return new Set(list.split('|').map(foldName));
}

/** Areas bigger than a country that name no list of countries ("EMEA", "Remote - Europe"). */
const AREAS = words(
  'emea|europe|european union|eu|eea|apac|asia|asia pacific|latam|latin america|south america|central america|north america|americas|the americas|amer|middle east|mena|africa|nordics|scandinavia|dach|cee|eastern europe|western europe|central europe|northern europe|southern europe|baltics|balkans|benelux|oceania|anz|caribbean|gcc|southeast asia',
);

/** Words that open a job to any country (decision 11: only these, never a bare "Remote"). */
const ANYWHERE = words('anywhere|worldwide|world wide|global|globally|anywhere in the world');

/** Words that are a location field but name no place. */
const FILLERS = words(
  'n/a|na|tbd|tba|location tbd|multiple locations|various locations|various|flexible|accepted|preferred|only|friendly|first|any|any location|other|none',
);

/** The country an English or local country name means ("Deutschland" -> DE). */
export function countryByName(name: string): string | null {
  return COUNTRIES.get(foldName(name))?.[0] ?? null;
}

/**
 * The country a two-letter code means, written in capitals where a country goes ("CH", "US", "UK").
 * Lower case ("in", "de") is a word, never a code.
 */
export function countryByCode(code: string): string | null {
  return COUNTRY_CODES.get(code) ?? null;
}

/** The ISO 3166-2 codes a region name or abbreviation can mean, table order first ("WA": US, AU). */
export function regionsByName(name: string): string[] {
  return REGIONS.get(foldName(name)) ?? [];
}

/** The country a city written on its own means, from the city table, or null when unknown. */
export function cityCountry(name: string): string | null {
  return CITIES.get(foldName(name))?.[0] ?? null;
}

export function isFiller(name: string): boolean {
  return FILLERS.has(foldName(name));
}

/** Everything the tables say about one name, folding it once. */
export interface NameFacts {
  anywhere: boolean;
  area: boolean;
  filler: boolean;
  /** Country by its name ("Deutschland"); codes are read apart, see countryByCode. */
  country: string | null;
  regions: string[];
  cityCountry: string | null;
}

export function nameFacts(name: string): NameFacts {
  const key = foldName(name);
  return {
    anywhere: ANYWHERE.has(key),
    area: AREAS.has(key),
    filler: FILLERS.has(key),
    country: COUNTRIES.get(key)?.[0] ?? null,
    regions: REGIONS.get(key) ?? [],
    cityCountry: CITIES.get(key)?.[0] ?? null,
  };
}
