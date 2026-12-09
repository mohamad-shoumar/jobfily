import type { City } from '../domain/city.js';

/**
 * The city file and the GeoNames dump it is built from.
 *
 * Data: GeoNames (https://www.geonames.org/), CC BY 4.0. The dump is cities15000.txt (every city
 * with 15,000 people or more) and admin1CodesASCII.txt (region names), both from
 * https://download.geonames.org/export/dump/. `pnpm --filter @jobfily/api build-places` turns them
 * into the committed city file (see build-places.cli.ts).
 */

/**
 * Feature codes left out: a part of a city (PPLX, such as "Dubai Marina"), and places no longer lived
 * in (historical, abandoned, destroyed).
 */
const LEFT_OUT = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW']);

/**
 * A numbered district named after its city ("Paris 15 Vaugirard", "Marseille 01", "Lyon 03"):
 * GeoNames lists some as towns. One whose city is in the same country is left out.
 */
const DISTRICT = /^(.+?) \d{2}(?: |$)/;

const CREDIT =
  '# Cities with 15,000 people or more, from GeoNames (https://www.geonames.org/), CC BY 4.0.';
const COLUMNS =
  '# name, ASCII name (empty when the same), region, country, population; tab-separated';

const rows = (text: string): string[][] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => line.replace(/\r$/, '').split('\t'));

/** Largest population first, then by name and country, so the same dump gives the same file. */
const byPopulation = (a: City, b: City): number =>
  b.population - a.population ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
  (a.country < b.country ? -1 : a.country > b.country ? 1 : 0);

/** The cities in GeoNames' cities15000.txt, with region names from admin1CodesASCII.txt. */
export function citiesFromGeoNames(citiesText: string, admin1Text: string): City[] {
  const regions = new Map<string, string>();
  for (const [code, name] of rows(admin1Text)) if (code && name) regions.set(code, name);
  const cities: City[] = [];
  for (const cols of rows(citiesText)) {
    const name = cols[1];
    const featureCode = cols[7];
    const country = cols[8];
    const admin1 = cols[10];
    const population = Number(cols[14]);
    if (!name || !country || featureCode === undefined || LEFT_OUT.has(featureCode)) continue;
    cities.push({
      name,
      asciiName: cols[2] || name,
      region: (admin1 && regions.get(`${country}.${admin1}`)) || null,
      country,
      population: Number.isFinite(population) ? population : 0,
    });
  }
  const names = new Set(cities.map((c) => `${c.country}|${c.name}`));
  const district = (c: City) => {
    const city = DISTRICT.exec(c.name)?.[1];
    return city !== undefined && names.has(`${c.country}|${city}`);
  };
  return cities.filter((c) => !district(c)).sort(byPopulation);
}

/** The committed city file's text: two comment lines, then one city per line. */
export function toCityFile(cities: readonly City[]): string {
  const lines = cities.map((c) =>
    [
      c.name,
      c.asciiName === c.name ? '' : c.asciiName,
      c.region ?? '',
      c.country,
      c.population,
    ].join('\t'),
  );
  return [CREDIT, COLUMNS, ...lines].join('\n') + '\n';
}

/** Reads the city file's text back. */
export function parseCityFile(text: string): City[] {
  return rows(text).map(([name = '', ascii = '', region = '', country = '', population = '0']) => ({
    name,
    asciiName: ascii || name,
    region: region || null,
    country,
    population: Number(population),
  }));
}
