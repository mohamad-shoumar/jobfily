import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { SavedFiltersStore, StoredFilters } from '../application/ports/saved-filters.js';
import type { SavedShortlistFilters } from '../domain/my-filters.js';

const COLUMNS = [
  'roles',
  'levels',
  'countries',
  'remote',
  'arrangements',
  'skills',
  'posted_within_days',
  'created_at',
  'updated_at',
] as const;

interface Row {
  roles: SavedShortlistFilters['roles'];
  levels: SavedShortlistFilters['levels'];
  countries: string[];
  remote: boolean;
  arrangements: SavedShortlistFilters['arrangements'];
  skills: string[];
  posted_within_days: number | null;
  created_at: Date;
  updated_at: Date;
}

const stored = (r: Row): StoredFilters => ({
  filters: {
    roles: r.roles,
    levels: r.levels,
    countries: r.countries,
    remote: r.remote,
    arrangements: r.arrangements,
    skills: r.skills,
    postedWithinDays: r.posted_within_days,
  },
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** A user's one saved set of filters (data rule 7): every query runs through the user-scope guard. */
export class KyselySavedFilters implements SavedFiltersStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async find(userId: string): Promise<StoredFilters | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('saved_filters')
      .select(COLUMNS)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? stored(row) : null;
  }

  async save(userId: string, filters: SavedShortlistFilters, at: Date): Promise<StoredFilters> {
    const values = {
      roles: filters.roles,
      levels: filters.levels,
      countries: filters.countries,
      remote: filters.remote,
      arrangements: filters.arrangements,
      skills: filters.skills,
      posted_within_days: filters.postedWithinDays,
    };
    const row = await this.db
      .insertInto('saved_filters')
      .values({ user_id: userId, ...values, created_at: at, updated_at: at })
      .onConflict((oc) => oc.column('user_id').doUpdateSet({ ...values, updated_at: at }))
      .returning(COLUMNS)
      .executeTakeFirstOrThrow();
    return stored(row);
  }
}
