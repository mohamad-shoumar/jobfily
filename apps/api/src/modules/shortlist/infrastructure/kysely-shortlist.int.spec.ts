import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { type StoredTuneJob, storeTuneJobs, type TuneJob } from '../../../testing/tune-catalog.js';
import {
  GetShortlist,
  type ShortlistEntry,
  type ShortlistRequest,
} from '../application/get-shortlist.js';
import { type ShortlistFilters, sinceOf } from '../domain/filters.js';
import { fits } from '../domain/judge.js';
import { KyselyShortlist } from './kysely-shortlist.js';
import { KyselyTitleWordWeights } from './kysely-title-word-weights.js';

// Real postings from evals/tagger/tune.json, tagged by the code rules and stored as the catalog
// stores them (testing/tune-catalog.ts). Their board dates are set here; the tune file has none.
const NOW = new Date('2026-12-03T12:00:00.000Z');
const d = (day: string) => new Date(`${day}T08:00:00.000Z`);

const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119'; // no level, no years, US
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22'; // Senior, hybrid, LT
const SKYDROPX = 'ashby:Skydropx:8c01a3d3-90b7-46f2-a846-a860d9cf3a66'; // no level, remote, AR/CO
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1'; // Junior, remote
const TERMGRID = 'lever:termgrid:11b495d2-f195-41d9-8389-159637db9fa1'; // mid, remote, IN
const SPHINX = 'greenhouse:sphinxdefense:5294849008'; // mid, hybrid, US
const HORIZON3 = 'ashby:horizon3ai:2f20ccd7-cdeb-44c0-8aef-3981be23602f'; // senior, remote, US
const LEOVEGAS = 'ashby:leovegasgroup:2cc9e2ec-2e9c-4ee8-b2dd-f4f7f8d9c698'; // senior, hybrid, ES
const ROOFSTACKS = 'lever:roofstacks:3b558b4c-4521-4283-9543-ee8ba9220c41'; // senior, TR
const BUZZ = 'greenhouse:buzzsolutions:5480960008'; // senior, remote, no place
const ZEELY = 'ashby:zeely:192b8f44-f011-49ec-8370-62333c35ad55'; // senior, remote, no place
const CAPCO = 'greenhouse:capco:8268408'; // mid, CA
const XAI = 'greenhouse:xai:5297311007'; // mid, US
const FAMPAY = 'lever:fampay:cf014ef0-218a-4041-a238-ff91c7b9a5bc'; // entry, IN
const SUPABASE = 'ashby:supabase:f6035bf8-4f44-4425-9944-d5509a3c8652'; // devops, anywhere
const CANONICAL = 'greenhouse:canonical:2925180'; // security, anywhere

const CATALOG: TuneJob[] = [
  { id: CALDER, postedAt: d('2026-11-25'), firstSeen: d('2026-11-26') },
  { id: SURFSHARK, postedAt: d('2026-11-20'), firstSeen: d('2026-11-20') },
  // No date from its board: it counts from the day the catalog first saw it.
  { id: SKYDROPX, postedAt: null, firstSeen: d('2026-11-28') },
  { id: MASTERBORN, postedAt: d('2026-11-29'), firstSeen: d('2026-11-29') },
  { id: TERMGRID, postedAt: d('2026-11-15'), firstSeen: d('2026-11-16') },
  // Open since 2021, never listed again: older than any window.
  { id: SPHINX, postedAt: d('2021-06-01'), firstSeen: d('2026-11-01') },
  // Open since 2021 and listed again last week: the new listing is what counts.
  {
    id: HORIZON3,
    postedAt: d('2021-02-01'),
    firstSeen: d('2026-10-01'),
    reposts: [{ postedAt: d('2026-11-27'), firstSeen: d('2026-11-27') }],
  },
  // Listed again, but that listing has closed since: only open listings count.
  {
    id: LEOVEGAS,
    postedAt: d('2021-02-01'),
    firstSeen: d('2026-10-01'),
    reposts: [{ postedAt: d('2026-11-27'), firstSeen: d('2026-11-27'), closed: true }],
  },
  { id: ROOFSTACKS, postedAt: d('2026-11-30'), firstSeen: d('2026-11-30'), status: 'closed' },
  // Three listed at the same moment: their order is decided by the later keys alone.
  { id: BUZZ, postedAt: d('2026-11-30'), firstSeen: d('2026-11-30') },
  { id: ZEELY, postedAt: d('2026-11-30'), firstSeen: d('2026-11-30') },
  { id: CAPCO, postedAt: d('2026-11-30'), firstSeen: d('2026-11-30') },
  { id: XAI, postedAt: d('2026-11-22'), firstSeen: d('2026-11-22') },
  { id: FAMPAY, postedAt: d('2026-11-21'), firstSeen: d('2026-11-21') },
  { id: SUPABASE, postedAt: d('2026-11-24'), firstSeen: d('2026-11-24') },
  { id: CANONICAL, postedAt: d('2026-11-24'), firstSeen: d('2026-11-24') },
];

/** The newest open listing of each job: its board's date, else the day it was first seen. */
function listedAt(job: TuneJob): Date {
  const listings = [job, ...(job.reposts ?? []).filter((r) => !r.closed)];
  return new Date(Math.max(...listings.map((l) => (l.postedAt ?? l.firstSeen).getTime())));
}

describe('the shortlist query on real Postgres (ADR 005, data rule 8)', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let stored: Map<string, StoredTuneJob>;
  let use: GetShortlist;

  beforeAll(async () => {
    t = await createTestDatabase();
    const jobs = await storeTuneJobs(t.db, CATALOG);
    stored = new Map(CATALOG.map((job, i) => [job.id, jobs[i]!]));
    const weights = new KyselyTitleWordWeights(t.db);
    await weights.refresh(NOW);
    use = new GetShortlist(new KyselyShortlist(t.db), weights, fixedClock(NOW));
  });
  afterAll(async () => t?.destroy());

  const jobId = (tuneId: string) => stored.get(tuneId)!.jobId;
  const tuneIdOf = (id: string) => [...stored].find(([, s]) => s.jobId === id)![0];

  function filters(overrides: Partial<ShortlistFilters> = {}): ShortlistRequest['filters'] {
    return {
      roles: ['backend'],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
      ...overrides,
    };
  }

  /** Every job the shortlist returns, page after page, in order. */
  async function all(
    f: ShortlistRequest['filters'],
    limit = 50,
    rest: Partial<ShortlistRequest> = {},
  ): Promise<ShortlistEntry[]> {
    const jobs: ShortlistEntry[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 100; page++) {
      const result = await use.execute({ filters: f, limit, cursor, ...rest });
      jobs.push(...result.jobs);
      cursor = result.nextCursor;
      if (cursor === null) return jobs;
    }
    throw new Error('more than 100 pages');
  }

  const tuneIds = (jobs: ShortlistEntry[]) => jobs.map((j) => tuneIdOf(j.id));

  it('a job with no level shows for a junior filter', async () => {
    const ids = tuneIds(await all(filters({ levels: ['entry'] })));
    expect(stored.get(CALDER)!.tags).toMatchObject({ level: null, yearsMin: null });
    expect(ids).toContain(CALDER);
    expect(ids).toContain(SKYDROPX);
    expect(ids).toContain(MASTERBORN);
  });

  it('a job tagged with evidence against the filter never shows', async () => {
    expect(stored.get(SURFSHARK)!.tags.level).toBe('senior');
    expect(tuneIds(await all(filters({ levels: ['entry'] })))).not.toContain(SURFSHARK);
    expect(stored.get(XAI)!.tags.countries).toEqual(['US']);
    expect(tuneIds(await all(filters({ countries: ['DE'] })))).not.toContain(XAI);
    expect(stored.get(SURFSHARK)!.tags.arrangement).toBe('hybrid');
    expect(tuneIds(await all(filters({ remote: true })))).not.toContain(SURFSHARK);
  });

  it('returns exactly the open jobs fits() keeps, across roles, levels, places, arrangements and dates', async () => {
    const cases: Partial<ShortlistFilters>[] = [
      {},
      { levels: ['entry'] },
      { levels: ['senior', 'staff_plus'] },
      { levels: ['mid'] },
      { countries: ['DE'] },
      { countries: ['US'] },
      { countries: ['IN', 'AR'] },
      { remote: true },
      { remote: true, countries: ['IN'] },
      { arrangements: ['remote'] },
      { arrangements: ['onsite'] },
      { roles: ['backend', 'devops_platform_sre', 'security'], countries: ['DE'] },
      { roles: ['security'], levels: ['entry'], remote: true },
      { postedWithinDays: 7 },
      { postedWithinDays: 365 },
    ];
    let nonEmpty = 0;
    for (const c of cases) {
      const f = { ...filters(c), postedWithinDays: c.postedWithinDays ?? 30 };
      const since = sinceOf(NOW, f.postedWithinDays);
      const expected = CATALOG.filter((job) => {
        if (job.status === 'closed') return false;
        const { tags } = stored.get(job.id)!;
        return fits({ ...tags, listedAt: listedAt(job) }, f, since);
      }).map((job) => job.id);
      const got = tuneIds(await all(f));
      expect(got.sort(), JSON.stringify(c)).toEqual(expected.sort());
      if (expected.length > 0 && expected.length < CATALOG.length - 2) nonEmpty++;
    }
    // Most cases keep some jobs and drop others, so the comparison has something to compare.
    expect(nonEmpty).toBeGreaterThanOrEqual(cases.length - 2);
  });

  it('dates: a 2021 opening listed again last week shows; one never listed again, or listed again on a listing since closed, does not', async () => {
    const ids = tuneIds(await all(filters()));
    expect(ids).toContain(HORIZON3);
    expect(ids).not.toContain(SPHINX);
    expect(ids).not.toContain(LEOVEGAS);
    const horizon = (await all(filters())).find((j) => j.id === jobId(HORIZON3))!;
    expect(horizon.listedAt).toEqual(d('2026-11-27'));
    expect(horizon.postedAt).toEqual(d('2021-02-01'));
  });

  it('dates: a posting with no board date counts from the day the catalog first saw it', async () => {
    const sky = (await all(filters())).find((j) => j.id === jobId(SKYDROPX))!;
    expect(sky.listedAt).toEqual(d('2026-11-28'));
    expect(sky.postedAt).toBeNull();
    expect(tuneIds(await all(filters({ postedWithinDays: 6 })))).toContain(SKYDROPX);
    expect(tuneIds(await all(filters({ postedWithinDays: 5 })))).not.toContain(SKYDROPX);
  });

  it('a closed job never shows', async () => {
    expect(tuneIds(await all(filters({ postedWithinDays: 365 })))).not.toContain(ROOFSTACKS);
  });

  it('pagination returns every row exactly once, in the order of one big page, ties included', async () => {
    for (const f of [filters(), filters({ skills: ['python', 'go'] }), filters({ remote: true })]) {
      const whole = (await all(f, 50)).map((j) => j.id);
      for (const size of [1, 2, 3]) {
        const paged = (await all(f, size)).map((j) => j.id);
        expect(paged).toEqual(whole);
        expect(new Set(paged).size).toBe(paged.length);
      }
    }
  });

  it('orders by your skills named, then title words, then the newest listing, then the newest id', async () => {
    const jobs = await all(filters({ skills: ['go', 'python', 'node.js'] }));
    const keys = jobs.map((j) => [
      j.matchedSkills.length,
      j.listedAt.getTime(),
      BigInt(j.id),
      tuneIdOf(j.id),
    ]);
    for (let i = 1; i < keys.length; i++) {
      const [s0] = keys[i - 1]!;
      const [s1] = keys[i]!;
      expect(s0, `${keys[i - 1]![3]} before ${keys[i]![3]}`).toBeGreaterThanOrEqual(s1 as number);
    }
    expect(jobs[0]!.matchedSkills.length).toBeGreaterThan(0);
  });

  it('among jobs naming as many of your skills, a title with your role word comes first; with none, the newest', async () => {
    // BUZZ, ZEELY and CAPCO were listed at one moment; only BUZZ and ZEELY say "Backend" in the
    // title, and "Java Backend Engineer – AI" (CAPCO) does too. SKYDROPX's title has none.
    const jobs = await all(filters());
    const rank = (tuneId: string) => jobs.findIndex((j) => j.id === jobId(tuneId));
    expect(rank(BUZZ)).toBeLessThan(rank(SKYDROPX));
    expect(rank(CAPCO)).toBeLessThan(rank(SKYDROPX));
    expect(rank(MASTERBORN)).toBeLessThan(rank(CALDER));
    // Among titles naming no role word, the newest listing first.
    expect(rank(SKYDROPX)).toBeLessThan(rank(CALDER));
  });

  it('title words come before the date: an older title naming your role ranks above a newer one that does not', async () => {
    expect(stored.get(TERMGRID)!.title).toMatch(/Backend/);
    expect(stored.get(SKYDROPX)!.title).not.toMatch(/Backend|Server/i);
    const jobs = await all(filters());
    const rank = (tuneId: string) => jobs.findIndex((j) => j.id === jobId(tuneId));
    // TERMGRID was listed 2026-11-15, SKYDROPX 2026-11-28.
    expect(rank(TERMGRID)).toBeLessThan(rank(SKYDROPX));
  });

  it('skills come before title words: a job naming your skill ranks above a Backend title that does not', async () => {
    const skill = stored
      .get(SKYDROPX)!
      .tags.skills.find((s) => !stored.get(BUZZ)!.tags.skills.includes(s));
    expect(skill).toBeDefined();
    const jobs = await all(filters({ skills: [skill!] }));
    const rank = (tuneId: string) => jobs.findIndex((j) => j.id === jobId(tuneId));
    expect(rank(SKYDROPX)).toBeLessThan(rank(BUZZ));
  });

  it('jobs to leave out are never returned', async () => {
    const without = await all(filters(), 50, { excludeJobIds: [jobId(CALDER), jobId(BUZZ)] });
    expect(tuneIds(without)).not.toContain(CALDER);
    expect(tuneIds(without)).not.toContain(BUZZ);
    expect(without.length).toBe((await all(filters())).length - 2);
  });

  it("each row carries its company, its lead posting's link and the quotes behind its reasons", async () => {
    const jobs = await all(filters({ levels: ['entry'], remote: true, skills: ['node.js'] }));
    const junior = jobs.find((j) => j.id === jobId(MASTERBORN))!;
    expect(junior).toMatchObject({
      title: 'Junior Backend Developer (Node.js)',
      company: 'masterborn-2',
      url: stored.get(MASTERBORN)!.url,
      level: 'entry',
      notStated: ['place'],
    });
    const evidence = stored.get(MASTERBORN)!.tags.evidence;
    expect(junior.reasons).toEqual([
      { filter: 'role', tag: 'role', value: 'backend', quote: evidence.role },
      { filter: 'level', tag: 'level', value: 'entry', quote: evidence.level },
      { filter: 'place', tag: 'arrangement', value: 'remote', quote: evidence.arrangement },
      { filter: 'posted', tag: 'listed', value: '2026-11-29', quote: null },
    ]);
    expect(junior.matchedSkills).toEqual([{ name: 'node.js', quote: evidence.skills['node.js'] }]);
    // HORIZON3's re-post was tagged last, so it leads: its link is the one shown.
    const horizon = (await all(filters())).find((j) => j.id === jobId(HORIZON3))!;
    expect(horizon.url).toBe(`${stored.get(HORIZON3)!.url}#repost-1`);
  });
});

// ADR 012: the merged tagger keeps the model's "not stated" level even where it keeps stated years,
// so a job can have years and no level. The code rules never leave that shape (they derive the
// level from the years), so these jobs have their level cleared after they are stored.
describe(
  'with no level stated, the required years decide the level filter',
  { timeout: 60_000 },
  () => {
    const CLEAREDGE = 'lever:clearedge:6da8e66e-b8e4-48fd-b80c-5893db33269a'; // 14 years
    const YEARS: [string, number][] = [
      [MASTERBORN, 1],
      [TERMGRID, 2],
      [CAPCO, 4],
      [BUZZ, 5],
      [ZEELY, 7],
      [CLEAREDGE, 14],
    ];
    let t: TestDatabase;
    let stored: StoredTuneJob[];
    let use: GetShortlist;

    beforeAll(async () => {
      t = await createTestDatabase();
      stored = await storeTuneJobs(
        t.db,
        YEARS.map(([id]) => ({ id, postedAt: d('2026-11-30'), firstSeen: d('2026-11-30') })),
      );
      await t.db.updateTable('jobs').set({ level: null }).execute();
      const weights = new KyselyTitleWordWeights(t.db);
      use = new GetShortlist(new KyselyShortlist(t.db), weights, fixedClock(NOW));
    });
    afterAll(async () => t?.destroy());

    it('the stored years are the ones the brackets are tested at', () => {
      expect(stored.map((s) => s.tags.yearsMin)).toEqual(YEARS.map(([, years]) => years));
    });

    it('each bracket (0-1, 2-4, 5-7, 8+) keeps exactly the jobs fits() keeps', async () => {
      const expected: Record<string, number[]> = {
        entry: [1],
        mid: [2, 4],
        senior: [5, 7],
        staff_plus: [14],
      };
      for (const [level, years] of Object.entries(expected)) {
        const f = {
          roles: ['backend' as const],
          levels: [level as 'entry'],
          countries: [],
          remote: false,
          arrangements: [],
          skills: [],
          postedWithinDays: 30,
        };
        const page = await use.execute({ filters: f, limit: 50 });
        const got = page.jobs.map((j) => stored.find((s) => s.jobId === j.id)!.tags.yearsMin);
        expect(
          got.sort((a, b) => a! - b!),
          level,
        ).toEqual(years);
        const byFits = stored.filter((s) =>
          fits({ ...s.tags, level: null, listedAt: d('2026-11-30') }, f, sinceOf(NOW, 30)),
        );
        expect(
          byFits.map((s) => s.tags.yearsMin).sort((a, b) => a! - b!),
          level,
        ).toEqual(years);
        for (const job of page.jobs) {
          expect(job.reasons.find((r) => r.filter === 'level')).toMatchObject({
            tag: 'years',
            value: level,
          });
        }
      }
    });
  },
);
