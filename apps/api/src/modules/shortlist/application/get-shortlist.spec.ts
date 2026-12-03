import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { toSkillBits } from '../../catalog/domain/skills/index.js';
import { decodeCursor, encodeCursor } from '../domain/cursor.js';
import { GetShortlist, ShortlistRefused, type ShortlistRequest } from './get-shortlist.js';
import type {
  ShortlistCatalog,
  ShortlistRow,
  ShortlistSearch,
  TitleWordWeights,
} from './ports/shortlist-catalog.js';

// The ports are filled in memory here; the query itself is tested on real Postgres in
// infrastructure/kysely-shortlist.int.spec.ts. These tests check the use case's own decisions.

const NOW = '2026-12-03T12:00:00.000Z';

function row(id: string, overrides: Partial<ShortlistRow> = {}): ShortlistRow {
  return {
    id,
    title: 'Backend Engineer',
    company: 'sphinxdefense',
    url: `https://job-boards.greenhouse.io/sphinxdefense/jobs/${id}`,
    excerpt: null,
    postedAt: null,
    role: 'backend',
    level: null,
    yearsMin: null,
    arrangement: 'hybrid',
    countries: ['US'],
    skills: ['go'],
    evidence: { role: 'Backend Engineer', arrangement: 'Hybrid', skills: { go: 'Golang' } },
    listedAt: new Date('2026-11-30T09:00:00.123Z'),
    rank: { skills: 1, titleWords: 2302, listedUs: '1764493200123456' },
    ...overrides,
  };
}

class Catalog implements ShortlistCatalog {
  searches: ShortlistSearch[] = [];
  constructor(private readonly rows: ShortlistRow[] = []) {}
  async search(search: ShortlistSearch): Promise<ShortlistRow[]> {
    this.searches.push(search);
    return this.rows.slice(0, search.limit);
  }
}

class Weights implements TitleWordWeights {
  asked: string[][] = [];
  constructor(private readonly known: Record<string, number> = {}) {}
  async weightsOf(words: string[]): Promise<Map<string, number>> {
    this.asked.push(words);
    return new Map(words.flatMap((w) => (w in this.known ? [[w, this.known[w]!]] : [])));
  }
  async refresh(): Promise<{ written: number; removed: number }> {
    throw new Error('not used here');
  }
}

function request(
  overrides: Partial<ShortlistRequest['filters']> = {},
  rest = {},
): ShortlistRequest {
  return {
    filters: {
      roles: ['backend'],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
      ...overrides,
    },
    limit: 20,
    ...rest,
  };
}

const setUp = (rows: ShortlistRow[] = [], weights: Record<string, number> = {}) => {
  const catalog = new Catalog(rows);
  const titleWeights = new Weights(weights);
  const use = new GetShortlist(catalog, titleWeights, fixedClock(NOW));
  return { catalog, titleWeights, use };
};

async function refusal(attempt: Promise<unknown>): Promise<ShortlistRefused> {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ShortlistRefused);
  return error as ShortlistRefused;
}

describe('GetShortlist', () => {
  it('refuses a request with no role before reading anything (data rule 8)', async () => {
    const { catalog, titleWeights, use } = setUp();
    const refused = await refusal(use.execute(request({ roles: [] })));
    expect(refused.problems).toEqual(['roles: pick at least one role (data rule 8)']);
    expect(catalog.searches).toEqual([]);
    expect(titleWeights.asked).toEqual([]);
  });

  it('refuses skills the registry does not know, naming them, before reading anything', async () => {
    const { catalog, use } = setUp();
    const refused = await refusal(
      use.execute(request({ skills: ['go', 'cobol-on-cogs', 'basic-plus'] })),
    );
    expect(refused.problems).toEqual([
      'skills: not in the skill registry: cobol-on-cogs, basic-plus',
    ]);
    expect(refused.name).toBe('ShortlistRefused');
    expect(catalog.searches).toEqual([]);
  });

  it('refuses a cursor it did not write', async () => {
    const { catalog, use } = setUp();
    const refused = await refusal(use.execute(request({}, { cursor: 'bm90IGEgY3Vyc29y' })));
    expect(refused.problems).toEqual(['cursor: not a cursor from this shortlist']);
    expect(catalog.searches).toEqual([]);
  });

  it('refuses a page size outside 1 to 50', async () => {
    const { use } = setUp();
    for (const limit of [0, 51, 2.5]) {
      const refused = await refusal(use.execute(request({}, { limit })));
      expect(refused.problems).toEqual(['limit: a whole number from 1 to 50']);
    }
  });

  it('takes a page of 1 or 50 jobs, and a window of 1 or 365 days', async () => {
    const { catalog, use } = setUp();
    for (const limit of [1, 50]) await use.execute(request({}, { limit }));
    for (const postedWithinDays of [1, 365]) await use.execute(request({ postedWithinDays }));
    expect(catalog.searches).toHaveLength(4);
  });

  it('refuses a date window outside 1 to 365 days', async () => {
    const { use } = setUp();
    for (const postedWithinDays of [0, 366, 1.5]) {
      const refused = await refusal(use.execute(request({ postedWithinDays })));
      expect(refused.problems).toEqual(['postedWithinDays: a whole number from 1 to 365']);
    }
  });

  it('names every problem of a request at once', async () => {
    const { use } = setUp();
    const refused = await refusal(
      use.execute(request({ roles: [], skills: ['nope'] }, { limit: 0 })),
    );
    expect(refused.problems).toHaveLength(3);
    expect(refused.message).toBe(refused.problems.join('; '));
  });

  it('with no date, searches the last 30 days; with one, that many days', async () => {
    const { catalog, use } = setUp();
    const first = await use.execute(request());
    await use.execute(request({ postedWithinDays: 7 }));
    expect(catalog.searches.map((s) => s.since.toISOString())).toEqual([
      '2026-11-03T12:00:00.000Z',
      '2026-11-26T12:00:00.000Z',
    ]);
    expect(first.postedWithinDays).toBe(30);
  });

  it('sends your skills as their fixed bits, under their canonical names', async () => {
    const { catalog, use } = setUp();
    await use.execute(request({ skills: ['Golang', 'Postgres'] }));
    expect(catalog.searches[0]!.skillBits).toBe(toSkillBits(['go', 'postgresql']));
    expect(catalog.searches[0]!.filters.skills).toEqual(['go', 'postgresql']);
  });

  it('sends the wanted title words with their weights; a word no open title holds is left out', async () => {
    const { catalog, titleWeights, use } = setUp([], { backend: 2.3, go: 1.2 });
    await use.execute(request({ skills: ['go'] }));
    expect(titleWeights.asked).toEqual([['backend', 'server', 'go']]);
    expect(catalog.searches[0]!.titleWords).toEqual([
      { word: 'backend', weight: 2.3 },
      { word: 'go', weight: 1.2 },
    ]);
  });

  it('asks for one row more than a page: with it, the next cursor is the last row shown', async () => {
    const rows = ['30', '20', '10'].map((id) => row(id));
    const { catalog, use } = setUp(rows);
    const page = await use.execute(request({}, { limit: 2 }));
    expect(catalog.searches[0]!.limit).toBe(3);
    expect(page.jobs.map((j) => j.id)).toEqual(['30', '20']);
    expect(decodeCursor(page.nextCursor!)).toEqual({ ...rows[1]!.rank, id: '20' });
  });

  it('the next cursor is the last row of the page, however long the page', async () => {
    const rows = ['40', '30', '20', '10'].map((id, i) =>
      row(id, { rank: { ...row(id).rank, skills: 4 - i } }),
    );
    const { use } = setUp(rows);
    const page = await use.execute(request({}, { limit: 3 }));
    expect(decodeCursor(page.nextCursor!)).toEqual({ ...rows[2]!.rank, id: '20' });
  });

  it('a page with no row after it has no next cursor', async () => {
    const { use } = setUp([row('30'), row('20')]);
    expect((await use.execute(request({}, { limit: 2 }))).nextCursor).toBeNull();
  });

  it('a cursor sends the search on from its row', async () => {
    const { catalog, use } = setUp();
    const cursor = { skills: 1, titleWords: 2302, listedUs: '1764493200123456', id: '20' };
    await use.execute(request({}, { cursor: encodeCursor(cursor) }));
    expect(catalog.searches[0]!.after).toEqual(cursor);
  });

  it("jobs to leave out (a signed-in user's hidden jobs) reach the search; none by default", async () => {
    const { catalog, use } = setUp();
    await use.execute(request());
    await use.execute(request({}, { excludeJobIds: ['7', '9'] }));
    expect(catalog.searches.map((s) => s.excludeJobIds)).toEqual([[], ['7', '9']]);
  });

  it('each job carries its reasons, matched skills and not-stated fields', async () => {
    const { use } = setUp([row('30')]);
    const page = await use.execute(request({ skills: ['go'], arrangements: ['hybrid'] }));
    expect(page.jobs[0]).toMatchObject({
      id: '30',
      company: 'sphinxdefense',
      url: 'https://job-boards.greenhouse.io/sphinxdefense/jobs/30',
      reasons: [
        { filter: 'role', tag: 'role', value: 'backend', quote: 'Backend Engineer' },
        { filter: 'arrangement', tag: 'arrangement', value: 'hybrid', quote: 'Hybrid' },
        { filter: 'posted', tag: 'listed', value: '2026-11-30', quote: null },
      ],
      matchedSkills: [{ name: 'go', quote: 'Golang' }],
      notStated: ['level', 'years'],
    });
  });
});
