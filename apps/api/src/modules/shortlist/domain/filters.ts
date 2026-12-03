import type { Arrangement, Level, Role } from '../../catalog/domain/taxonomy.js';

/** What a user is looking for, as the shortlist reads it (data rule 8: roles are never empty). */
export interface ShortlistFilters {
  roles: Role[];
  /** Empty: every level. */
  levels: Level[];
  /** ISO 3166-1 alpha-2 codes of the countries you can work in; empty: anywhere. */
  countries: string[];
  /** You take remote jobs: with no countries, any remote job is in place. */
  remote: boolean;
  /** Empty: every arrangement. */
  arrangements: Arrangement[];
  /** Canonical names from the skill registry (see resolveSkills). */
  skills: string[];
  postedWithinDays: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The start of "posted within N days": N whole days before now. */
export function sinceOf(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

/** Data rule 8: with no date given, the shortlist reads the last 30 days. */
export const DEFAULT_POSTED_WITHIN_DAYS = 30;
export const MAX_POSTED_WITHIN_DAYS = 365;
export const MAX_PAGE_SIZE = 50;
