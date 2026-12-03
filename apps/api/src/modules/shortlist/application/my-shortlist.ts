import type { Clock } from '../../../shared/clock.js';
import { MAX_POSTED_WITHIN_DAYS } from '../domain/filters.js';
import { jobIdOf } from '../domain/hidden-jobs.js';
import {
  type FilterOverrides,
  filtersFor,
  type SavedShortlistFilters,
} from '../domain/my-filters.js';
import { resolveSkills } from '../domain/skills.js';
import { type GetShortlist, type ShortlistPage, ShortlistRefused } from './get-shortlist.js';
import type { HiddenJob, HiddenJobs, JobHide } from './ports/hidden-jobs.js';
import type { SavedFiltersStore, StoredFilters } from './ports/saved-filters.js';

/**
 * The signed-in user's own shortlist: their saved filters, the jobs they marked "not for me", and
 * their shortlist read with both. Every use case takes the user id from the session, first, and
 * touches only that user's rows (data rule 7).
 */

/** The user's saved filters; null when they have saved none (the web app then shows onboarding). */
export class GetSavedFilters {
  constructor(private readonly store: SavedFiltersStore) {}

  execute(userId: string): Promise<StoredFilters | null> {
    return this.store.find(userId);
  }
}

/**
 * Saves the user's filters, checked whole first: no role (data rule 8), a skill the registry does not
 * know or a date window out of range is refused, naming the field, and nothing is saved. Skills are
 * stored under the registry's names.
 */
export class SaveFilters {
  constructor(
    private readonly store: SavedFiltersStore,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, filters: SavedShortlistFilters): Promise<StoredFilters> {
    const problems: string[] = [];
    if (filters.roles.length === 0) problems.push('roles: pick at least one role (data rule 8)');
    const skills = resolveSkills(filters.skills);
    if (skills.unknown.length > 0)
      problems.push(`skills: not in the skill registry: ${skills.unknown.join(', ')}`);
    const days = filters.postedWithinDays;
    if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= MAX_POSTED_WITHIN_DAYS))
      problems.push(`postedWithinDays: a whole number from 1 to ${MAX_POSTED_WITHIN_DAYS}`);
    if (problems.length > 0) throw new ShortlistRefused(problems);
    return this.store.save(userId, { ...filters, skills: skills.known }, this.clock.now());
  }
}

/** "Not for me": hides a job from the user's shortlist, with a reason and an optional note. */
export class HideJob {
  constructor(
    private readonly hidden: HiddenJobs,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, jobIdText: string, hide: JobHide): Promise<'hidden' | 'not_found'> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return 'not_found';
    return (await this.hidden.hide(userId, jobId, hide, this.clock.now())) ? 'hidden' : 'not_found';
  }
}

/** Undo "not for me". A job the user did not hide is not found, whoever else hid it (eval 13). */
export class UnhideJob {
  constructor(private readonly hidden: HiddenJobs) {}

  async execute(userId: string, jobIdText: string): Promise<'unhidden' | 'not_found'> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return 'not_found';
    return (await this.hidden.unhide(userId, jobId)) ? 'unhidden' : 'not_found';
  }
}

export class ListHiddenJobs {
  constructor(private readonly hidden: HiddenJobs) {}

  execute(userId: string): Promise<HiddenJob[]> {
    return this.hidden.list(userId);
  }
}

export interface MyShortlistRequest {
  /** The filters this request names; each replaces the saved one for this request only. */
  overrides: FilterOverrides;
  cursor?: string | null;
  limit: number;
}

export interface MyShortlistPage {
  page: ShortlistPage;
  /** The filters applied, the date filled in. */
  filters: Omit<SavedShortlistFilters, 'postedWithinDays'> & { postedWithinDays: number };
  /** Saved skills the registry has since retired, left out of the ranking. */
  retiredSkills: string[];
}

/**
 * The signed-in user's shortlist: their saved filters, each overridden by the request when it names
 * it, and never a job they hid. With nothing saved and no role named, it is refused (data rule 8).
 */
export class GetMyShortlist {
  constructor(
    private readonly store: SavedFiltersStore,
    private readonly hidden: HiddenJobs,
    private readonly shortlist: GetShortlist,
  ) {}

  async execute(userId: string, request: MyShortlistRequest): Promise<MyShortlistPage> {
    const saved = await this.store.find(userId);
    const { filters, retiredSkills } = filtersFor(saved?.filters ?? null, request.overrides);
    // Checked before the hidden jobs are read: a refused request reads nothing more.
    if (filters.roles.length === 0)
      throw new ShortlistRefused(['roles: pick at least one role (data rule 8)']);
    const page = await this.shortlist.execute({
      filters,
      cursor: request.cursor ?? null,
      limit: request.limit,
      excludeJobIds: await this.hidden.jobIds(userId),
    });
    return {
      page,
      filters: {
        ...filters,
        skills: resolveSkills(filters.skills).known,
        postedWithinDays: page.postedWithinDays,
      },
      retiredSkills,
    };
  }
}
