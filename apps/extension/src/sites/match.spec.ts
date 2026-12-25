import { describe, expect, it } from 'vitest';
import { matches, searches } from './match';

describe('searches', () => {
  it('asks for the town and country first, then less', () => {
    expect(searches('London, GB', { city: 'London', country: 'GB' })).toEqual([
      'London, GB',
      'London',
      'United Kingdom',
    ]);
    expect(searches('London', { city: 'London', country: 'Ireland' })).toEqual([
      'London',
      'Ireland',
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
