import { type CityIndex, indexCities, type PlaceResult, searchCities } from '../domain/search.js';
import type { CityList } from './ports/city-list.js';

/**
 * City search for the onboarding's "Where do you live" step. The cities are loaded on the first
 * search and kept in memory; a load that fails is tried again on the next search.
 */
export class SearchPlaces {
  private index: Promise<CityIndex> | null = null;

  constructor(private readonly cities: CityList) {}

  async execute(query: { q: string; country?: string | undefined }): Promise<PlaceResult[]> {
    return searchCities(await this.loaded(), query);
  }

  private loaded(): Promise<CityIndex> {
    this.index ??= this.cities.load().then(indexCities, (error: unknown) => {
      this.index = null;
      throw error;
    });
    return this.index;
  }
}
