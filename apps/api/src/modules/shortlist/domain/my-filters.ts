import { countryByCode } from '../../catalog/domain/places/lexicon.js';
import type { Arrangement, Level, Role } from '../../catalog/domain/taxonomy.js';
import type { ShortlistFilters } from './filters.js';
import { resolveSkills } from './skills.js';

/** One user's saved filters: the shortlist's filters, with no date meaning the default window. */
export interface SavedShortlistFilters {
  roles: Role[];
  levels: Level[];
  countries: string[];
  remote: boolean;
  arrangements: Arrangement[];
  /** The skill registry's names, resolved when saved. */
  skills: string[];
  /** Null: data rule 8's default, the last 30 days. */
  postedWithinDays: number | null;
}

/** What a request may name for itself; a filter it leaves out is the saved one. */
export type FilterOverrides = Partial<ShortlistFilters>;

/** The filters a request is checked against, the date optional (data rule 8 fills it in). */
export type RequestFilters = Omit<ShortlistFilters, 'postedWithinDays'> & {
  postedWithinDays?: number;
};

/** A user with nothing saved: no role, which the shortlist refuses (data rule 8). */
export const NO_SAVED_FILTERS: SavedShortlistFilters = {
  roles: [],
  levels: [],
  countries: [],
  remote: false,
  arrangements: [],
  skills: [],
  postedWithinDays: null,
};

/**
 * A signed-in user's filters for one request: the saved ones, each replaced by the request's own
 * value when it names that filter. Saved skills are resolved again, because the registry may have
 * retired one since: it is left out and named (`retiredSkills`) instead of refusing every request
 * until the user saves again. Skills the request names are passed on as given, for the shortlist to
 * check and refuse by name.
 */
export function filtersFor(
  saved: SavedShortlistFilters | null,
  overrides: FilterOverrides,
): { filters: RequestFilters; retiredSkills: string[] } {
  const base = saved ?? NO_SAVED_FILTERS;
  const savedSkills = overrides.skills === undefined ? resolveSkills(base.skills) : null;
  const filters: RequestFilters = {
    roles: overrides.roles ?? base.roles,
    levels: overrides.levels ?? base.levels,
    // Saved before "UK" was read as GB: jobs carry GB only.
    countries: overrides.countries ?? [
      ...new Set(base.countries.map((code) => countryByCode(code) ?? code)),
    ],
    remote: overrides.remote ?? base.remote,
    arrangements: overrides.arrangements ?? base.arrangements,
    skills: overrides.skills ?? savedSkills!.known,
  };
  const days = overrides.postedWithinDays ?? base.postedWithinDays;
  if (days !== null) filters.postedWithinDays = days;
  return { filters, retiredSkills: savedSkills?.unknown ?? [] };
}
