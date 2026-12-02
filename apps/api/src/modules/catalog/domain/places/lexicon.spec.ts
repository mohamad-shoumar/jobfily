import { describe, expect, it } from 'vitest';
import { CITY_NAMES } from './cities.data.js';
import { COUNTRY_NAMES } from './countries.data.js';
import {
  cityCountry,
  countryByCode,
  countryByName,
  foldName,
  nameFacts,
  regionsByName,
} from './lexicon.js';
import { REGION_NAMES } from './regions.data.js';

const lines = (table: string) => table.split('\n').filter((line) => line !== '');
const isoCodes = new Set(lines(COUNTRY_NAMES).map((line) => line.split(' ')[0]));

describe('place tables', () => {
  it('uses only ISO codes from the country table, so a typo cannot invent a country', () => {
    for (const line of lines(CITY_NAMES)) expect(isoCodes, line).toContain(line.split(' ')[0]);
    for (const line of lines(REGION_NAMES)) {
      const [country] = line.split(' ')[0]!.split('-');
      expect(isoCodes, line).toContain(country);
    }
  });

  it('writes every country code as two capital letters', () => {
    for (const code of isoCodes) expect(code).toMatch(/^[A-Z]{2}$/);
  });

  it('gives a city one country only, so a bare city never means two places', () => {
    const seen = new Map<string, string>();
    for (const line of lines(CITY_NAMES)) {
      const [code, names] = [line.slice(0, 2), line.slice(3)];
      for (const name of names.split('|')) {
        const key = foldName(name);
        expect(seen.get(key) ?? code, `${name} is listed under two countries`).toBe(code);
        seen.set(key, code);
      }
    }
  });
});

describe('foldName', () => {
  it('ignores accents, case, dots, hyphens and extra spaces', () => {
    expect(foldName('İstanbul')).toBe('istanbul');
    expect(foldName('U.S.')).toBe('us');
    expect(foldName('Tel-Aviv')).toBe('tel aviv');
    expect(foldName('  São   Paulo ')).toBe('sao paulo');
    expect(foldName('Land O’ Lakes')).toBe("land o' lakes");
    expect(foldName('Japan_Tokyo')).toBe('japan tokyo');
  });
});

describe('lookups', () => {
  it('finds a country by any of its names', () => {
    expect(countryByName('Deutschland')).toBe('DE');
    expect(countryByName('USA')).toBe('US');
    expect(countryByName('UK')).toBe('GB');
    expect(countryByName('Türkiye')).toBe('TR');
    expect(countryByName('Atlantis')).toBeNull();
  });

  it('reads a two-letter code as a country only in capitals', () => {
    expect(countryByCode('DE')).toBe('DE');
    expect(countryByCode('UK')).toBe('GB');
    expect(countryByCode('de')).toBeNull();
    expect(countryByCode('in')).toBeNull();
    expect(countryByCode('USA')).toBeNull();
    expect(countryByCode('ZZ')).toBeNull();
  });

  it('lists every region an abbreviation can mean, in table order', () => {
    expect(regionsByName('WA')).toEqual(['US-WA', 'AU-WA']);
    expect(regionsByName('Karnataka')).toEqual(['IN-KA']);
    expect(regionsByName('Paris')).toEqual([]);
  });

  it('knows the country of a city written bare', () => {
    expect(cityCountry('Bengaluru')).toBe('IN');
    expect(cityCountry('São Paulo')).toBeNull();
    // The crawl wrote Lockhart only as Lockhart, TX (23 mentions, 16 bare).
    expect(cityCountry('Lockhart')).toBe('US');
    expect(cityCountry('Rijeka')).toBeNull();
  });

  it('tells areas, anywhere words and fillers apart', () => {
    expect(nameFacts('EMEA')).toEqual(expect.objectContaining({ area: true, anywhere: false }));
    expect(nameFacts('Worldwide')).toEqual(
      expect.objectContaining({ area: false, anywhere: true }),
    );
    expect(nameFacts('N/A').filler).toBe(true);
    expect(nameFacts('London')).toEqual({
      anywhere: false,
      area: false,
      filler: false,
      country: null,
      regions: [],
      cityCountry: 'GB',
    });
  });
});
