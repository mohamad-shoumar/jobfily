import { describe, expect, it } from 'vitest';
import { cityFrom, cityQueries, pickCity, pickHome } from './city';

/** What Lever's city search answered for "London", 2026-12-11 (jobs.lever.co, board mulberry). */
const LEVER_LONDON = ['London, Greater London, England, GBR', 'London, ON, CAN', 'London, OH, USA'];
/** What Greenhouse's answered for "Cordoba", 2026-12-11 (board monzo, posting 6635595), with the city's name changed. */
const GREENHOUSE_CORDOBA = [
  'Cordoba, Spain',
  'Cordobae, Rio De Janeiro, Brazil',
  'El Cordoba, Tamaulipas, Mexico',
  'Cordoba, Loreto, Peru',
  'Greater Cordoba Area, Andalusia, Spain',
];

describe('pickCity takes the city of the right country only', () => {
  it.each([
    [LEVER_LONDON, { city: 'London', region: 'England', country: 'GB' }, 0],
    [LEVER_LONDON, { city: 'london', region: null, country: 'United Kingdom' }, 0],
    [LEVER_LONDON, { city: 'London', region: 'Ontario', country: 'CA' }, 1],
    [LEVER_LONDON, { city: 'London', region: 'Ohio', country: 'US' }, 2],
    [GREENHOUSE_CORDOBA, { city: 'Cordoba', region: 'Andalusia', country: 'ES' }, 0],
    [GREENHOUSE_CORDOBA, { city: 'Cordoba', region: null, country: 'PE' }, 3],
  ])('%#', (options, place, at) => {
    expect(pickCity(options, place)).toBe(options[at]);
  });

  it('leaves it when the list has the name in other countries only', () => {
    expect(pickCity(LEVER_LONDON, { city: 'London', region: null, country: 'ZA' })).toBeNull();
    expect(pickCity([], { city: 'London', region: null, country: 'GB' })).toBeNull();
  });

  it('never takes the same name in another US state', () => {
    const ohio = { city: 'London', region: 'Kentucky', country: 'US' };
    expect(pickCity(LEVER_LONDON, ohio)).toBeNull();
  });

  it('leaves two cities of one name in one country, unless one is the city itself', () => {
    const berlins = ['Berlin, Schleswig-Holstein, Germany', 'Berlin, Berlin, Germany'];
    expect(pickCity(berlins, { city: 'Berlin', region: null, country: 'DE' })).toBe(berlins[1]);
    const neustadts = ['Neustadt, Hesse, Germany', 'Neustadt, Saxony, Germany'];
    expect(pickCity(neustadts, { city: 'Neustadt', region: null, country: 'DE' })).toBeNull();
    expect(pickCity(neustadts, { city: 'Neustadt', region: 'Saxony', country: 'DE' })).toBe(
      neustadts[1],
    );
  });

  it('takes a city that is a country', () => {
    const options = ['Singapore, SGP', 'Singapore']; // Lever, 2026-12-11.
    const singapore = { city: 'Singapore', region: null, country: 'SG' };
    expect(options).toContain(pickCity(options, singapore));
    expect(pickCity(['Singapore'], singapore)).toBe('Singapore');
  });

  it('takes the first of two spellings of one city', () => {
    // Greenhouse's answer for "São Paulo, Brazil", 2026-12-11.
    const options = ['São Paulo, Brazil', 'Sao Paulo, Brazil'];
    expect(pickCity(options, { city: 'São Paulo', region: 'São Paulo', country: 'BR' })).toBe(
      'São Paulo, Brazil',
    );
  });

  it.each([
    ['Illinois', 'Springfield, IL, USA'],
    // In a list of one country's towns of one name, only the region tells which is the user's.
    [null, null],
  ])('knows a state by its letters, and takes no town when several fit: %s', (region, option) => {
    const springfields = ['Springfield, MO, USA', 'Springfield, IL, USA', 'Springfield, MA, USA'];
    expect(pickCity(springfields, { city: 'Springfield', region, country: 'US' })).toBe(option);
  });

  it.each([
    ['GB', 'London, England'],
    ['GB', 'London, Great Britain'],
    ['NL', 'Amsterdam, Holland'],
    ['DE', 'Berlin, Deutschland'],
    ['CZ', 'Prague, Czech Republic'],
    ['AE', 'Dubai, UAE'],
    ['TR', 'Istanbul, Türkiye'],
  ])('knows the other names of a country: %s, "%s"', (country, option) => {
    expect(pickCity([option], { city: option.split(',')[0]!, region: null, country })).toBe(option);
  });

  it('a country alone is no city, unless the list is of countries', () => {
    const london = { city: 'London', region: null, country: 'GB' };
    expect(pickCity(['United Kingdom', 'Ukraine'], london)).toBeNull();
    expect(pickHome(['United Kingdom', 'Ukraine'], london)).toBe('United Kingdom');
    expect(pickHome(['United Kingdom', 'London, England, United Kingdom'], london)).toBe(
      'London, England, United Kingdom',
    );
  });

  // What Lever's search answered for "City, Country", 2026-12-11 (board mulberry).
  it.each([
    [
      ['São Paulo', 'São Paulo', 'BR'],
      'São Paulo, BRA',
      ['São Paulo, BRA', 'São Paulo, Pariquera-Açu, São Paulo, BRA'],
    ],
    [
      ['Istanbul', 'Istanbul', 'TR'],
      'İstanbul, TUR',
      ['İstanbul, Fatih, İstanbul, TUR', 'İstanbul, TUR'],
    ],
    [
      ['Cordoba', 'Andalusia', 'ES'],
      'Cordoba, Andalusia, ESP',
      ['Cordoba, Andalusia, Cordoba, ESP', 'Cordoba, Andalusia, ESP', 'Cordoba, ESP'],
    ],
    [
      ['Warsaw', 'Mazovia', 'PL'],
      'Warsaw, Warszawa, Mazowieckie, POL',
      [
        'Warsaw, Warszawa, Mazowieckie, POL',
        'Warsaw, Warszawa, Masovian, POL',
        'Warszawa, Osie, Świecki, Kujawsko-pomorskie, POL',
      ],
    ],
    [
      ['Newcastle', null, 'GB'],
      null,
      ['Newcastle, Newcastle upon Tyne, England, GBR', 'Newcastle, Shropshire, England, GBR'],
    ],
  ])('%j is %s', ([city, region, country], option, options) => {
    expect(pickCity(options, { city: city!, region: region!, country: country! })).toBe(option);
  });

  it('reads accents and "City" loosely', () => {
    expect(
      pickCity(['São Paulo, SP, BRA'], { city: 'Sao Paulo', region: null, country: 'BR' }),
    ).toBe('São Paulo, SP, BRA');
    expect(
      pickCity(['New York, NY, USA'], { city: 'New York City', region: 'New York', country: 'US' }),
    ).toBe('New York, NY, USA');
  });
});

describe('cityQueries', () => {
  it('starts with the city, and in the US and Canada with its state', () => {
    expect(cityQueries({ city: 'Leeds', region: 'England', country: 'GB' })).toEqual([
      'Leeds',
      'Leeds, England',
    ]);
    expect(cityQueries({ city: 'New York City', region: 'New York', country: 'US' })).toEqual([
      'New York, New York',
      'New York City',
      'New York',
    ]);
    expect(cityQueries({ city: 'Leeds', region: null, country: 'GB' })).toEqual(['Leeds']);
  });
});

describe('cityFrom', () => {
  it('reads a city only when the country is named', () => {
    expect(cityFrom('Leeds, England, United Kingdom')).toEqual({
      city: 'Leeds',
      region: 'England',
      country: 'United Kingdom',
    });
    expect(cityFrom('Leeds')).toBeNull();
  });
});
