/** Finding an answer among a site's own options. */

export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Whether an option is this answer: the same words; case, accents and spaces aside. */
export const matches = (option: string, answer: string | undefined) =>
  answer !== undefined && answer.trim() !== '' && plain(option) === plain(answer);

export interface Place {
  /** "City, Country". */
  text: string;
  city?: string;
  region?: string | null;
  /** A name or a two-letter code. */
  country?: string;
}

const names = new Intl.DisplayNames(['en'], { type: 'region' });

/** Ways a site may write a country: "United Kingdom", "UK", "GB". */
function countryNames(country: string): string[] {
  const code = /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : codeOf(country);
  if (!code) return [plain(country)];
  return [names.of(code) ?? country, country, code, ...(OTHER_NAMES[code] ?? [])].map(plain);
}
const OTHER_NAMES: Record<string, string[]> = {
  GB: ['UK', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  US: ['USA', 'United States of America'],
  CZ: ['Czech Republic'],
  TR: ['Turkey', 'Türkiye'],
  NL: ['The Netherlands'],
  AE: ['UAE'],
  KR: ['South Korea', 'Korea'],
  MK: ['Macedonia (FYROM)'],
  CI: ["Côte d'Ivoire", 'Ivory Coast'],
  MM: ['Myanmar'],
  HK: ['Hong Kong'],
  PS: ['Palestine'],
  CD: ['Democratic Republic of the Congo'],
};

function codeOf(name: string): string | undefined {
  const wanted = plain(name);
  for (const [code, others] of Object.entries(OTHER_NAMES))
    if (others.some((other) => plain(other) === wanted)) return code;
  for (let i = 65; i <= 90; i++)
    for (let j = 65; j <= 90; j++) {
      const code = String.fromCharCode(i, j);
      const of = names.of(code);
      if (of !== undefined && of !== code && plain(of) === wanted) return code;
    }
  return undefined;
}

const pieces = (text: string) => text.split(',').map(plain).filter(Boolean);

function known(place: Place): { city: string; region: string | null; countries: string[] } {
  const parts = place.text.split(',').map((p) => p.trim());
  const city = place.city ?? parts[0] ?? '';
  const country = place.country ?? (parts.length > 1 ? parts.at(-1)! : '');
  return {
    city: plain(city),
    region: place.region ? plain(place.region) : null,
    countries: country ? countryNames(country) : [],
  };
}

/** What to type into a place search, best first. */
export function searches(place: Place): string[] {
  const city = place.city ?? place.text.split(',')[0]!.trim();
  const country = place.country ?? place.text.split(',').slice(1).at(-1)?.trim();
  const name = country && /^[A-Z]{2}$/.test(country) ? names.of(country) : country;
  return [...new Set([place.text, city, name].filter((q): q is string => !!q))];
}

/**
 * Which option is the place: the same city in the same country (and region, when several are), or
 * the country alone when the list holds countries. Null when none is: never a town of the same name
 * elsewhere.
 */
export function pickPlace(options: string[], place: Place): number | null {
  const { city, region, countries } = known(place);
  const here = options.map((option, index) => ({ index, parts: pieces(option) }));
  const inCountry = here.filter(
    ({ parts }) => countries.length === 0 || parts.some((p, i) => i > 0 && countries.includes(p)),
  );
  const towns = inCountry.filter(({ parts }) => parts[0] === city);
  const town = towns.find(({ parts }) => region !== null && parts.includes(region)) ?? towns[0];
  if (town) return town.index;
  const country = here.find(({ parts }) => parts.length === 1 && countries.includes(parts[0]!));
  return country?.index ?? null;
}
