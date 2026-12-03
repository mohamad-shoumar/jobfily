import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { GetShortlist, ShortlistRefused } from './get-shortlist.js';
import {
  GetMyShortlist,
  GetSavedFilters,
  HideJob,
  ListHiddenJobs,
  SaveFilters,
  UnhideJob,
} from './my-shortlist.js';
import type { HiddenJob, HiddenJobs, JobHide } from './ports/hidden-jobs.js';
import type { SavedFiltersStore, StoredFilters } from './ports/saved-filters.js';
import type {
  ShortlistCatalog,
  ShortlistRow,
  ShortlistSearch,
  TitleWordWeights,
} from './ports/shortlist-catalog.js';
import type { SavedShortlistFilters } from '../domain/my-filters.js';

// The ports are filled in memory here; the Postgres versions are tested on real Postgres in
// infrastructure/kysely-my-shortlist.int.spec.ts. These tests check the use cases' own decisions.

const T0 = new Date('2026-12-03T12:00:00.000Z');
const T1 = new Date('2026-12-04T08:30:00.000Z');
const ADA = '0b9d6a52-3f2e-4c41-9a4b-6a1f7c1d2e01';
const GRACE = '0b9d6a52-3f2e-4c41-9a4b-6a1f7c1d2e02';
const JOBS = new Set(['11', '12', '13']);

class MemoryFilters implements SavedFiltersStore {
  rows = new Map<string, StoredFilters>();
  async find(userId: string) {
    return this.rows.get(userId) ?? null;
  }
  async save(userId: string, filters: SavedShortlistFilters, at: Date) {
    const before = this.rows.get(userId);
    const row = { filters, createdAt: before?.createdAt ?? at, updatedAt: at };
    this.rows.set(userId, row);
    return row;
  }
}

/** As Postgres does, a job id that is not a bigint is an error, never a row that is not there. */
function bigintColumn(jobId: string): void {
  if (!/^-?\d{1,19}$/.test(jobId))
    throw new Error(`invalid input syntax for type bigint: "${jobId}"`);
}

class MemoryHidden implements HiddenJobs {
  rows: (HiddenJob & { userId: string })[] = [];
  async hide(userId: string, jobId: string, hide: JobHide, at: Date) {
    bigintColumn(jobId);
    if (!JOBS.has(jobId)) return false;
    const before = this.rows.find((r) => r.userId === userId && r.jobId === jobId);
    if (before) Object.assign(before, hide);
    else
      this.rows.push({
        userId,
        jobId,
        title: `Job ${jobId}`,
        company: 'Example',
        ...hide,
        hiddenAt: at,
      });
    return true;
  }
  async unhide(userId: string, jobId: string) {
    bigintColumn(jobId);
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.userId === userId && r.jobId === jobId));
    return this.rows.length < before;
  }
  async list(userId: string) {
    return this.rows.filter((r) => r.userId === userId).map(({ userId: _userId, ...job }) => job);
  }
  async jobIds(userId: string) {
    return this.rows.filter((r) => r.userId === userId).map((r) => r.jobId);
  }
}

function row(id: string): ShortlistRow {
  return {
    id,
    title: 'Backend Engineer',
    company: 'Example',
    url: null,
    excerpt: null,
    postedAt: null,
    role: 'backend',
    level: null,
    yearsMin: null,
    arrangement: null,
    countries: [],
    skills: [],
    evidence: {
      role: 'Backend Engineer',
      level: null,
      yearsMin: null,
      arrangement: null,
      countries: null,
      skills: {},
    },
    listedAt: T0,
    rank: { skills: 0, titleWords: 0, listedUs: '1' },
  };
}

class Catalog implements ShortlistCatalog {
  searches: ShortlistSearch[] = [];
  async search(search: ShortlistSearch) {
    this.searches.push(search);
    return ['11', '12', '13']
      .filter((id) => !search.excludeJobIds.includes(id))
      .map(row)
      .slice(0, search.limit);
  }
}

const noWeights: TitleWordWeights = {
  weightsOf: async () => new Map(),
  refresh: async () => ({ written: 0, removed: 0 }),
};

const FILTERS: SavedShortlistFilters = {
  roles: ['backend'],
  levels: [],
  countries: [],
  remote: false,
  arrangements: [],
  skills: ['Golang', 'Postgres'],
  postedWithinDays: null,
};

function setup() {
  const filters = new MemoryFilters();
  const hidden = new MemoryHidden();
  const catalog = new Catalog();
  const shortlist = new GetShortlist(catalog, noWeights, fixedClock(T0));
  return {
    filters,
    hidden,
    catalog,
    save: (at = T0) => new SaveFilters(filters, fixedClock(at)),
    get: new GetSavedFilters(filters),
    hide: new HideJob(hidden, fixedClock(T0)),
    unhide: new UnhideJob(hidden),
    list: new ListHiddenJobs(hidden),
    mine: new GetMyShortlist(filters, hidden, shortlist),
  };
}

describe('saved filters', () => {
  it('are saved under the skill registry names, with when they were saved', async () => {
    const s = setup();
    const saved = await s.save().execute(ADA, FILTERS);
    expect(saved).toEqual({
      filters: { ...FILTERS, skills: ['go', 'postgresql'] },
      createdAt: T0,
      updatedAt: T0,
    });
    expect(await s.get.execute(ADA)).toEqual(saved);
  });

  it('saving again replaces them and keeps when they were first saved', async () => {
    const s = setup();
    await s.save(T0).execute(ADA, FILTERS);
    const again = await s.save(T1).execute(ADA, { ...FILTERS, roles: ['data'] });
    expect(again).toMatchObject({ filters: { roles: ['data'] }, createdAt: T0, updatedAt: T1 });
  });

  it('are refused, naming the field, with no role, an unknown skill or a date window out of range; nothing is saved', async () => {
    const s = setup();
    const refused = async (filters: SavedShortlistFilters) =>
      s
        .save()
        .execute(ADA, filters)
        .then(
          () => null,
          (e: unknown) => (e instanceof ShortlistRefused ? e.problems : e),
        );
    expect(await refused({ ...FILTERS, roles: [] })).toEqual([
      'roles: pick at least one role (data rule 8)',
    ]);
    expect(
      await refused({ ...FILTERS, skills: ['go', 'cobol-on-cogs', 'basic-on-bikes'] }),
    ).toEqual(['skills: not in the skill registry: cobol-on-cogs, basic-on-bikes']);
    expect(await refused({ ...FILTERS, postedWithinDays: 0 })).toEqual([
      'postedWithinDays: a whole number from 1 to 365',
    ]);
    expect(await refused({ ...FILTERS, postedWithinDays: 366 })).toEqual([
      'postedWithinDays: a whole number from 1 to 365',
    ]);
    expect(await refused({ ...FILTERS, postedWithinDays: 2.5 })).toEqual([
      'postedWithinDays: a whole number from 1 to 365',
    ]);
    expect(await s.get.execute(ADA)).toBeNull();
    expect(await s.save().execute(ADA, { ...FILTERS, postedWithinDays: 1 })).toBeTruthy();
    expect(await s.save().execute(ADA, { ...FILTERS, postedWithinDays: 365 })).toBeTruthy();
  });

  it("are each user's own: another user has none", async () => {
    const s = setup();
    await s.save().execute(ADA, FILTERS);
    expect(await s.get.execute(GRACE)).toBeNull();
  });
});

describe('"not for me"', () => {
  it('hides a job with its reason and note, and lists it', async () => {
    const s = setup();
    expect(await s.hide.execute(ADA, '12', { reason: 'wrong_level', note: 'Too junior' })).toBe(
      'hidden',
    );
    expect(await s.list.execute(ADA)).toEqual([
      {
        jobId: '12',
        title: 'Job 12',
        company: 'Example',
        reason: 'wrong_level',
        note: 'Too junior',
        hiddenAt: T0,
      },
    ]);
  });

  it('a job id that is not one, or a job that does not exist, is not found and hides nothing', async () => {
    const s = setup();
    expect(await s.hide.execute(ADA, 'abc', { reason: 'other', note: null })).toBe('not_found');
    expect(await s.hide.execute(ADA, '99', { reason: 'other', note: null })).toBe('not_found');
    expect(await s.list.execute(ADA)).toEqual([]);
  });

  it('undo shows the job again; undoing a job you did not hide is not found', async () => {
    const s = setup();
    await s.hide.execute(ADA, '12', { reason: 'company', note: null });
    expect(await s.unhide.execute(GRACE, '12')).toBe('not_found');
    expect(await s.unhide.execute(ADA, 'x12')).toBe('not_found');
    expect(await s.unhide.execute(ADA, '12')).toBe('unhidden');
    expect(await s.unhide.execute(ADA, '12')).toBe('not_found');
    expect(await s.list.execute(ADA)).toEqual([]);
  });
});

describe("the signed-in user's shortlist", () => {
  it('reads the saved filters and leaves out the jobs they hid', async () => {
    const s = setup();
    await s.save().execute(ADA, FILTERS);
    await s.hide.execute(ADA, '12', { reason: 'wrong_stack', note: null });
    const mine = await s.mine.execute(ADA, { overrides: {}, limit: 20 });
    expect(mine.page.jobs.map((j) => j.id)).toEqual(['11', '13']);
    expect(mine.filters).toEqual({
      ...FILTERS,
      skills: ['go', 'postgresql'],
      postedWithinDays: 30,
    });
    expect(mine.retiredSkills).toEqual([]);
    const search = s.catalog.searches.at(-1)!;
    expect(search.excludeJobIds).toEqual(['12']);
    expect(search.filters.roles).toEqual(['backend']);
  });

  it("another user's hidden jobs and filters never reach it", async () => {
    const s = setup();
    await s.save().execute(ADA, FILTERS);
    await s.save().execute(GRACE, { ...FILTERS, roles: ['data'] });
    await s.hide.execute(ADA, '12', { reason: 'other', note: null });
    const graces = await s.mine.execute(GRACE, { overrides: {}, limit: 20 });
    expect(graces.page.jobs.map((j) => j.id)).toEqual(['11', '12', '13']);
    expect(s.catalog.searches.at(-1)!.filters.roles).toEqual(['data']);
  });

  it('an override applies to that request only, never to the saved filters', async () => {
    const s = setup();
    await s.save().execute(ADA, FILTERS);
    const mine = await s.mine.execute(ADA, {
      overrides: { roles: ['data'], postedWithinDays: 7 },
      limit: 5,
      cursor: null,
    });
    expect(mine.filters.roles).toEqual(['data']);
    expect(mine.page.postedWithinDays).toBe(7);
    expect(s.catalog.searches.at(-1)!.limit).toBe(6);
    expect((await s.get.execute(ADA))!.filters.roles).toEqual(['backend']);
  });

  it('with nothing saved and no role given, it is refused naming roles (data rule 8)', async () => {
    const s = setup();
    await expect(s.mine.execute(ADA, { overrides: {}, limit: 20 })).rejects.toThrow(
      ShortlistRefused,
    );
    expect(s.catalog.searches).toEqual([]);
  });

  it('a saved skill since retired is left out and named, so the list still loads', async () => {
    const s = setup();
    await s.save().execute(ADA, FILTERS);
    s.filters.rows.get(ADA)!.filters.skills = ['go', 'cobol-on-cogs'];
    const mine = await s.mine.execute(ADA, { overrides: {}, limit: 20 });
    expect(mine.retiredSkills).toEqual(['cobol-on-cogs']);
    expect(mine.filters.skills).toEqual(['go']);
  });
});
