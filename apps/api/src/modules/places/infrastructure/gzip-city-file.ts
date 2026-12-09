import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { CityList } from '../application/ports/city-list.js';
import type { City } from '../domain/city.js';
import { parseCityFile } from './geonames.js';

/**
 * The committed city file, gzipped: cities.tsv.gz next to this file (the api's build copies it into
 * dist). Data from GeoNames (https://www.geonames.org/), CC BY 4.0. To build it again, see
 * build-places.cli.ts.
 */
export const CITY_FILE = new URL('./cities.tsv.gz', import.meta.url);

export class GzipCityFile implements CityList {
  constructor(private readonly file: URL = CITY_FILE) {}

  async load(): Promise<readonly City[]> {
    const text = (await promisify(gunzip)(await readFile(this.file))).toString('utf8');
    return parseCityFile(text);
  }
}
