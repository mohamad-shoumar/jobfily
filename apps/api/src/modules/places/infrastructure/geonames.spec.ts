import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { citiesFromGeoNames, parseCityFile, toCityFile } from './geonames.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8');
const cities = citiesFromGeoNames(
  fixture('cities15000.sample.txt'),
  fixture('admin1CodesASCII.sample.txt'),
);

describe('reading the GeoNames dump', () => {
  it('keeps each city with its name, ASCII name, region name, country and population', () => {
    expect(cities.find((c) => c.name === 'Łódź')).toEqual({
      name: 'Łódź',
      asciiName: 'Lodz',
      region: 'Łódź Voivodeship',
      country: 'PL',
      population: 639890,
    });
  });

  it('gives no region when the dump has none for the city (Aruba has no admin1 regions)', () => {
    expect(cities.find((c) => c.name === 'Oranjestad')?.region).toBeNull();
  });

  it('leaves out a part of a city (PPLX: Dubai Marina) and a place no longer lived in (PPLQ: Lumbala)', () => {
    const names = cities.map((c) => c.name);
    expect(names).not.toContain('Dubai Marina');
    expect(names).not.toContain('Lumbala');
    expect(cities).toHaveLength(8);
  });

  it('leaves out a numbered district of a city in the same country (Paris 15 Vaugirard), listed as a town', () => {
    const names = cities.map((c) => c.name);
    expect(names).toContain('Paris');
    expect(names).not.toContain('Paris 15 Vaugirard');
  });

  it('orders the cities by population, largest first, so the file is the same each time', () => {
    expect(cities.slice(0, 3).map((c) => c.name)).toEqual(['São Paulo', 'Paris', 'Porto Alegre']);
    const populations = cities.map((c) => c.population);
    expect(populations).toEqual([...populations].sort((a, b) => b - a));
  });
});

describe('the city file', () => {
  it('credits GeoNames on its first line, and reads back exactly what was written', () => {
    const text = toCityFile(cities);
    expect(text.split('\n')[0]).toMatch(/^# .*GeoNames.*CC BY 4\.0/);
    expect(parseCityFile(text)).toEqual(cities);
  });

  it('writes the ASCII name only when it differs from the name', () => {
    const lines = toCityFile(cities).split('\n');
    expect(lines).toContain('Porto\t\tPorto\tPT\t252687');
    expect(lines).toContain('Łódź\tLodz\tŁódź Voivodeship\tPL\t639890');
    expect(lines).toContain('Oranjestad\t\t\tAW\t29998');
  });
});
