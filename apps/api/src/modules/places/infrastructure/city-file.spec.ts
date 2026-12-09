import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_FILE, GzipCityFile } from './gzip-city-file.js';

// The committed data file itself, built from GeoNames by `pnpm --filter @jobfily/api build-places`.
describe('the committed city file', () => {
  it('stays small: under 1.5 MB', () => {
    expect(statSync(fileURLToPath(CITY_FILE)).size).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('loads every city with a two-letter country and a population, São Paulo among them', async () => {
    const cities = await new GzipCityFile().load();
    expect(cities.length).toBeGreaterThan(30_000);
    for (const city of cities) {
      expect(city.country).toMatch(/^[A-Z]{2}$/);
      expect(city.name.length).toBeGreaterThan(0);
      expect(Number.isInteger(city.population)).toBe(true);
    }
    expect(cities.find((c) => c.name === 'São Paulo' && c.country === 'BR')).toMatchObject({
      asciiName: 'Sao Paulo',
      region: 'São Paulo',
    });
    expect(cities.find((c) => c.name === 'Paris 15 Vaugirard')).toBeUndefined();
  });
});
