import { describe, expect, it } from 'vitest';
import type { City } from '../domain/city.js';
import type { CityList } from './ports/city-list.js';
import { SearchPlaces } from './search-places.js';

// Real rows from GeoNames cities15000, downloaded 2026-12-10.
const PORTO: City = {
  name: 'Porto',
  asciiName: 'Porto',
  region: 'Porto',
  country: 'PT',
  population: 252687,
};
const LISBON: City = {
  name: 'Lisbon',
  asciiName: 'Lisbon',
  region: 'Lisbon',
  country: 'PT',
  population: 517802,
};

/** A city list that counts its loads, and fails the first `failures` of them. */
class CountingList implements CityList {
  loads = 0;
  constructor(private failures = 0) {}
  async load(): Promise<readonly City[]> {
    this.loads++;
    if (this.failures > 0) {
      this.failures--;
      throw new Error('the city file could not be read');
    }
    return [PORTO, LISBON];
  }
}

describe('SearchPlaces', () => {
  it('loads the cities once, on the first search, and keeps them', async () => {
    const list = new CountingList();
    const search = new SearchPlaces(list);
    expect(list.loads).toBe(0);
    const [a, b] = await Promise.all([search.execute({ q: 'por' }), search.execute({ q: 'lis' })]);
    expect(a).toEqual([{ city: 'Porto', region: 'Porto', country: 'PT' }]);
    expect(b).toEqual([{ city: 'Lisbon', region: 'Lisbon', country: 'PT' }]);
    await search.execute({ q: 'porto', country: 'PT' });
    expect(list.loads).toBe(1);
  });

  it('a load that fails is tried again on the next search', async () => {
    const list = new CountingList(1);
    const search = new SearchPlaces(list);
    await expect(search.execute({ q: 'por' })).rejects.toThrow(/could not be read/);
    expect(await search.execute({ q: 'por' })).toEqual([
      { city: 'Porto', region: 'Porto', country: 'PT' },
    ]);
    expect(list.loads).toBe(2);
  });
});
