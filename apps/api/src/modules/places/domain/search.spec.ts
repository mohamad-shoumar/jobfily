import { describe, expect, it } from 'vitest';
import type { City } from './city.js';
import { indexCities, normalizeName, searchCities } from './search.js';

// Real rows from GeoNames cities15000 (name, ASCII name, admin1 region, country, population),
// downloaded 2026-12-10. Shuffled on purpose: the index orders them itself.
const CITIES: City[] = [
  ['Porto Velho', 'Porto Velho', 'Rondônia', 'BR', 548952],
  ['York', 'York', 'England', 'GB', 156135],
  ['Paulista', 'Paulista', 'Pernambuco', 'BR', 342167],
  ['Porto', 'Porto', 'Porto', 'PT', 252687],
  ['Saint Paul', 'Saint Paul', 'Minnesota', 'US', 303176],
  ['New York City', 'New York City', 'New York', 'US', 8804190],
  ['Porto Alegre', 'Porto Alegre', 'Rio Grande do Sul', 'BR', 1488252],
  ['São Paulo', 'Sao Paulo', 'São Paulo', 'BR', 12400232],
  ['Pau', 'Pau', 'New Aquitaine', 'FR', 82697],
  ['Yorkton', 'Yorkton', 'Saskatchewan', 'CA', 16343],
  ['York', 'York', 'Pennsylvania', 'US', 43992],
  ['Łódź', 'Lodz', 'Łódź Voivodeship', 'PL', 639890],
  ['Porto-Novo', 'Porto-Novo', 'Ouémé', 'BJ', 264320],
  ['Portoviejo', 'Portoviejo', 'Manabí', 'EC', 321800],
  ['Porto Seguro', 'Porto Seguro', 'Bahia', 'BR', 182630],
  ['Porto Amboim', 'Porto Amboim', 'Kwanza Sul', 'AO', 91605],
  ['Porto Ferreira', 'Porto Ferreira', 'São Paulo', 'BR', 56504],
  ['Porto Feliz', 'Porto Feliz', 'São Paulo', 'BR', 53402],
  ['Porto Nacional', 'Porto Nacional', 'Tocantins', 'BR', 53316],
  ['Oranjestad', 'Oranjestad', null, 'AW', 29998],
  ['Saint-Étienne', 'Saint-Etienne', 'Auvergne-Rhône-Alpes', 'FR', 176280],
].map(([name, asciiName, region, country, population]) => ({
  name,
  asciiName,
  region,
  country,
  population,
})) as City[];

const index = indexCities(CITIES);
const search = (q: string, country?: string) =>
  searchCities(index, { q, country }).map((p) => `${p.city}, ${p.country}`);

describe('city search', () => {
  it('finds a city by the start of its name, whatever the case', () => {
    expect(search('LODZ')).toEqual(['Łódź, PL']);
    expect(search('oranj')).toEqual(['Oranjestad, AW']);
  });

  it('ignores accents, both in the text and in the name', () => {
    expect(search('sao paulo')).toEqual(['São Paulo, BR']);
    expect(search('são paulo')).toEqual(['São Paulo, BR']);
    expect(search('Łódź')).toEqual(['Łódź, PL']);
  });

  it('reads a hyphen or a dot as a space', () => {
    expect(search('saint etienne')).toEqual(['Saint-Étienne, FR']);
    expect(search('saint-e')).toEqual(['Saint-Étienne, FR']);
    expect(search('porto novo')).toEqual(['Porto-Novo, BJ']);
  });

  it('puts an exact name first, then names that start with the text, then names with a word that does, each by population', () => {
    expect(search('york')).toEqual(['York, GB', 'York, US', 'Yorkton, CA', 'New York City, US']);
    expect(search('pau')).toEqual(['Pau, FR', 'Paulista, BR', 'São Paulo, BR', 'Saint Paul, US']);
  });

  it('answers at most 8 places', () => {
    const porto = search('porto');
    expect(porto).toHaveLength(8);
    expect(porto.slice(0, 4)).toEqual([
      'Porto, PT',
      'Porto Alegre, BR',
      'Porto Velho, BR',
      'Portoviejo, EC',
    ]);
  });

  it('keeps only one country when one is given', () => {
    expect(search('york', 'US')).toEqual(['York, US', 'New York City, US']);
    expect(search('porto', 'PT')).toEqual(['Porto, PT']);
    expect(search('porto', 'DE')).toEqual([]);
  });

  it('answers nothing for a text shorter than 2 letters', () => {
    expect(search('')).toEqual([]);
    expect(search('p')).toEqual([]);
    expect(search(' p ')).toEqual([]);
    expect(search('--')).toEqual([]);
    expect(search('ło')).toEqual(['Łódź, PL']);
  });

  it('gives the name as written, its region (null when it has none) and the country code', () => {
    expect(searchCities(index, { q: 'sao p' })).toEqual([
      { city: 'São Paulo', region: 'São Paulo', country: 'BR' },
    ]);
    expect(searchCities(index, { q: 'oranjestad' })).toEqual([
      { city: 'Oranjestad', region: null, country: 'AW' },
    ]);
  });

  it('lists the same city, region and country once', () => {
    // GeoNames has two San Vicente in Misiones, Argentina, and one in Buenos Aires.
    const sanVicente = (region: string, population: number): City => ({
      name: 'San Vicente',
      asciiName: 'San Vicente',
      region,
      country: 'AR',
      population,
    });
    const twins = indexCities([
      sanVicente('Misiones', 29231),
      sanVicente('Buenos Aires', 90021),
      sanVicente('Misiones', 38247),
    ]);
    expect(searchCities(twins, { q: 'san vicente', country: 'AR' })).toEqual([
      { city: 'San Vicente', region: 'Buenos Aires', country: 'AR' },
      { city: 'San Vicente', region: 'Misiones', country: 'AR' },
    ]);
  });
});

describe('normalizeName', () => {
  it('drops accents, folds letters that have no accent to drop, and keeps letters and digits only', () => {
    expect(normalizeName('Île-de-France')).toBe('ile de france');
    expect(normalizeName('Łódź')).toBe('lodz');
    expect(normalizeName('Tromsø')).toBe('tromso');
    expect(normalizeName('  St. Louis ')).toBe('st louis');
    expect(normalizeName('İstanbul')).toBe('istanbul');
    expect(normalizeName('Hawr al ‘Anz')).toBe('hawr al anz');
  });
});
