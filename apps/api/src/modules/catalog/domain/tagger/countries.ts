import { countriesOf, parseLocation } from '../places/index.js';
import type { Tagged } from '../taxonomy.js';
import { notStated } from './not-stated.js';
import type { TaggerInput } from './types.js';

/**
 * Countries the job can be done from, as ISO codes; ["*"] = anywhere (LABELLING.md, decision 11).
 * Read from the location's own words: "London, UK" is GB, "Remote - US" is US, several places give
 * all their countries. "Worldwide", "Anywhere" or "Global" is ["*"]. An area with no country list
 * ("Remote - EMEA", "Europe") and a bare "Remote" are not_stated, as is a town the tables don't know.
 */
export function tagCountries(input: TaggerInput): Tagged<string[]> {
  const location = parseLocation(input.locationText);
  if (location.anywhere) return { value: ['*'], evidence: location.anywhere.text };
  if (location.areas.length > 0) return notStated();
  const codes = countriesOf(location);
  if (codes.length === 0) return notStated();
  const named = location.places.filter((p) => p.country !== null);
  const start = named[0]!.start;
  const end = named[named.length - 1]!.end;
  return { value: codes, evidence: input.locationText!.slice(start, end) };
}
