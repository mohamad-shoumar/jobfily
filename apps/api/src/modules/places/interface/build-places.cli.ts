import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CITY_FILE } from '../infrastructure/gzip-city-file.js';
import { citiesFromGeoNames, toCityFile } from '../infrastructure/geonames.js';

/**
 * Builds the committed city file from a GeoNames dump. Data: GeoNames (https://www.geonames.org/),
 * CC BY 4.0. To build it again, in an empty folder outside the repo:
 *
 *   curl -LO https://download.geonames.org/export/dump/cities15000.zip
 *   curl -LO https://download.geonames.org/export/dump/admin1CodesASCII.txt
 *   unzip cities15000.zip
 *
 * then, from the repo:
 *
 *   pnpm --filter @jobfily/api build-places <folder>/cities15000.txt <folder>/admin1CodesASCII.txt
 *
 * It writes apps/api/src/modules/places/infrastructure/cities.tsv.gz (or a third argument).
 */
async function main(): Promise<void> {
  const [citiesPath, admin1Path, out] = process.argv.slice(2);
  if (!citiesPath || !admin1Path) {
    console.error('usage: build-places <cities15000.txt> <admin1CodesASCII.txt> [out.tsv.gz]');
    process.exit(2);
  }
  // pnpm --filter runs this in apps/api; paths are read from where the command was typed.
  const at = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);
  const cities = citiesFromGeoNames(
    await readFile(at(citiesPath), 'utf8'),
    await readFile(at(admin1Path), 'utf8'),
  );
  // Level 9, and no file name or time in the gzip header: the same dump gives the same bytes.
  const gz = gzipSync(toCityFile(cities), { level: 9 });
  const target = out ? at(out) : fileURLToPath(CITY_FILE);
  await writeFile(target, gz);
  console.log(`${cities.length} cities, ${gz.length} bytes: ${target}`);
}

await main();
