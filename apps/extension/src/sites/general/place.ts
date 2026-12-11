import type { Answer } from '../../form/types';
import { wordsOf } from './text';

/** Choosing the user's own city among a place search's suggestions. */

export type Place = NonNullable<Extract<Answer, { kind: 'text' }>['place']>;

/** How place lists write some countries, beside their English name and codes. */
const ALSO: Record<string, string[]> = {
  US: ['USA', 'United States of America'],
  GB: ['UK', 'GBR', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  AE: ['UAE', 'ARE'],
  NL: ['NLD', 'Holland'],
  DE: ['DEU', 'Deutschland'],
  CZ: ['CZE', 'Czech Republic'],
  KR: ['KOR', 'South Korea'],
  TR: ['TUR', 'Turkey'],
};

/** Every way a list may name a country given as a name or a two-letter code. */
function countryNames(country: string): string[] {
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const isCode = /^[A-Za-z]{2}$/.test(country);
  const code = isCode
    ? country.toUpperCase()
    : (Object.keys(ALSO).find((key) => wordsOf(names.of(key) ?? '') === wordsOf(country)) ?? '');
  const name = isCode ? (names.of(code) ?? country) : country;
  return [name, code, ...(ALSO[code] ?? [])].map(wordsOf).filter((word) => word !== '');
}

/**
 * The index of the suggestion that is the place, or null. The city must come first and the country
 * must be named: "London, ON, Canada" is not London in the United Kingdom.
 */
export function pickPlace(
  suggestions: string[],
  text: string,
  place: Place | undefined,
): number | null {
  if (!place) {
    const at = suggestions.findIndex((suggestion) => wordsOf(suggestion) === wordsOf(text));
    return at < 0 ? null : at;
  }
  const city = wordsOf(place.city);
  const countries = countryNames(place.country);
  const region = place.region === null ? '' : wordsOf(place.region);
  const fits = suggestions
    .map((suggestion, at) => ({ at, words: ` ${wordsOf(suggestion)} ` }))
    .filter(
      ({ words }) =>
        words.startsWith(` ${city} `) && countries.some((name) => words.endsWith(` ${name} `)),
    );
  const best = fits.find(({ words }) => region !== '' && words.includes(` ${region} `)) ?? fits[0];
  return best?.at ?? null;
}
