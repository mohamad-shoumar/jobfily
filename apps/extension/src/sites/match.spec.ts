import { describe, expect, it } from 'vitest';
import { matches, pickPlace, searches } from './match';

const LONDONS = [
  'Londonderry, Derry City and Strabane, Northern Ireland, United Kingdom',
  'London, Ontario, Canada',
  'London, Greater London, England, United Kingdom',
];
const place = (city: string, country: string, region: string | null = null) => ({
  text: `${city}, ${country}`,
  city,
  region,
  country,
});

describe('pickPlace', () => {
  it.each([
    ['a country code', place('London', 'GB'), 2],
    ['a country name', place('London', 'United Kingdom'), 2],
    ['another country', place('London', 'CA'), 1],
    ['only a text', { text: 'London, United Kingdom' }, 2],
    ['a town that is not listed', place('Leeds', 'GB'), null],
    ['a town listed in other countries only', place('London', 'US'), null],
  ])('%s', (_name, wanted, at) => {
    expect(pickPlace(LONDONS, wanted)).toBe(at);
  });

  it('uses the region to choose between two towns of one name', () => {
    const towns = ['Springfield, Missouri, United States', 'Springfield, Illinois, United States'];
    expect(pickPlace(towns, place('Springfield', 'US', 'Illinois'))).toBe(1);
  });

  it('takes the country when the list holds countries', () => {
    expect(pickPlace(['United Kingdom', 'Ukraine'], place('London', 'GB'))).toBe(0);
  });

  it('knows the other names of a country, and reads past accents', () => {
    expect(pickPlace(['Prague, Czechia'], place('Prague', 'Czech Republic'))).toBe(0);
    expect(pickPlace(['Zürich, Zurich, Switzerland'], place('Zurich', 'CH'))).toBe(0);
  });
});

describe('searches', () => {
  it('asks for the town and country first, then less', () => {
    expect(searches(place('London', 'GB'))).toEqual(['London, GB', 'London', 'United Kingdom']);
    expect(searches({ text: 'London, United Kingdom' })).toEqual([
      'London, United Kingdom',
      'London',
      'United Kingdom',
    ]);
  });
});

describe('matches', () => {
  it('wants the same words', () => {
    expect(matches(' Prefer not to say ', 'prefer not to say')).toBe(true);
    expect(matches('I don’t wish to answer', "I don't wish to answer")).toBe(true);
    expect(matches('Yes, with sponsorship', 'Yes')).toBe(false);
    expect(matches('', '')).toBe(false);
  });
});
