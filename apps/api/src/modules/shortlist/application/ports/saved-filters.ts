import type { SavedShortlistFilters } from '../../domain/my-filters.js';

/** A user's saved filters, and when they were first and last saved. */
export interface StoredFilters {
  filters: SavedShortlistFilters;
  createdAt: Date;
  updatedAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their row. */
export interface SavedFiltersStore {
  find(userId: string): Promise<StoredFilters | null>;
  /** Saves the user's one set of filters, replacing any before; `createdAt` stays the first save's. */
  save(userId: string, filters: SavedShortlistFilters, at: Date): Promise<StoredFilters>;
}
