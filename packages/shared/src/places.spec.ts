import { describe, expect, it } from 'vitest';
import { PlaceSearchQuery, PlaceSearchResponse } from './places.js';

const problems = (input: unknown): string[] => {
  const parsed = PlaceSearchQuery.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

describe('GET /places', () => {
  it('trims the text and upper-cases the country', () => {
    expect(PlaceSearchQuery.parse({ q: '  Porto ', country: 'pt' })).toEqual({
      q: 'Porto',
      country: 'PT',
    });
  });

  it('reads an empty country as no country', () => {
    expect(PlaceSearchQuery.parse({ q: 'Porto', country: '' })).toEqual({ q: 'Porto' });
    expect(PlaceSearchQuery.parse({ q: 'Porto' })).toEqual({ q: 'Porto' });
  });

  it('takes a short text (the answer is then empty), but refuses one over 60 characters', () => {
    expect(PlaceSearchQuery.parse({ q: 'P' })).toEqual({ q: 'P' });
    expect(problems({ q: 'x'.repeat(60) })).toEqual([]);
    expect(problems({ q: 'x'.repeat(61) })).toEqual(['q']);
  });

  it('refuses no text, a text given twice, and a country that is not two letters', () => {
    expect(problems({})).toEqual(['q']);
    expect(problems({ q: ['Porto', 'Lisbon'] })).toEqual(['q']);
    expect(problems({ q: 'Porto', country: 'Portugal' })).toEqual(['country']);
  });

  it('answers at most 8 places, each with a city, a region or null, and a country code', () => {
    const place = { city: 'Oranjestad', region: null, country: 'AW' };
    expect(PlaceSearchResponse.parse({ places: [place] })).toEqual({ places: [place] });
    expect(PlaceSearchResponse.safeParse({ places: Array(9).fill(place) }).success).toBe(false);
  });
});
