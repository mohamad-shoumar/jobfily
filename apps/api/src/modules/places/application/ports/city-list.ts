import type { City } from '../../domain/city.js';

/** Every city the search knows, read once. */
export interface CityList {
  load(): Promise<readonly City[]>;
}
