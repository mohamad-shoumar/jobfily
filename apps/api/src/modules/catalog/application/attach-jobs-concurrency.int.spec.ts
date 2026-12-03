import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../../../database/database.js';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { FetchBoard, type FetchBoardResult } from './fetch-board.js';

// Recorded real reply (boards/__fixtures__): Lever metabase, 2026-09, two developer postings
// (Analytics Engineer, CI Engineer). Many boards of one company serve it at once, as when a company
// lists its openings on several boards and the worker fetches them together. Half the boards list
// the postings in the opposite order, so two fetches meet the two openings in opposite orders.
// Postgres, the repositories and the use case are real; each fetch is its own transaction on its
// own connection.

const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450';
type Raw = Record<string, unknown>;
const metabase = () => boardFixture('lever-metabase-2026-09.json') as Raw[];
const urlOf = (slug: string) => `https://api.lever.co/v0/postings/${slug}?mode=json`;
const NOW = new Date('2026-12-01T02:00:00.000Z');
const BOARDS = 12;
const ROUNDS = 3;

describe('Attach under concurrent fetches: one open job per opening', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let db: Database;
  let companyId: string;
  const clock: Clock = { now: () => new Date(NOW) };

  beforeAll(async () => {
    t = await createTestDatabase();
    // One connection per fetch, so the transactions really run side by side.
    db = createDatabase(t.url, { max: BOARDS + 4 });
  });
  afterAll(async () => {
    await db?.destroy();
    await t?.destroy();
  });

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
    companyId = (
      await t.db
        .insertInto('companies')
        .values({ name: 'Metabase' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  });

  const addBoard = async (slug: string): Promise<string> =>
    (
      await t.db
        .insertInto('boards')
        .values({ company_id: companyId, ats: 'lever', slug, state: 'active' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;

  const fetcher = (boards: RecordedBoards) => (boardId: string) =>
    new FetchBoard({
      store: new KyselyCatalogStore(db),
      sources: boardSources,
      http: boards,
      clock,
      aiTaggerVersion: null,
    }).execute(boardId);

  /**
   * What must hold whatever order the transactions ran in: every open developer posting is on an open
   * job, every open job has an open posting, no closed job keeps an open posting, and the open jobs
   * have one key each (the database also refuses a second open job for a key).
   */
  const invariants = async () => {
    const { rows } = await sql<{ problem: string; n: string }>`
      select 'open developer posting with no open job' as problem, count(*)::text as n
        from postings p left join jobs j on j.id = p.job_id
        where p.closed_at is null and p.verdict = 'developer' and (j.id is null or j.status <> 'open')
      union all
      select 'open job with no open posting', count(*)::text from jobs j
        where j.status = 'open'
          and not exists (select 1 from postings p where p.job_id = j.id and p.closed_at is null)
      union all
      select 'key with two open jobs', count(*)::text from (
        select dedup_key from jobs where status = 'open' group by dedup_key having count(*) > 1) d`.execute(
      t.db,
    );
    return Object.fromEntries(rows.map((r) => [r.problem, Number(r.n)]));
  };

  const openJobs = async () =>
    (
      await sql<{ id: string; postings: string }>`
        select j.id::text, count(p.id)::text as postings from jobs j
        join postings p on p.job_id = j.id and p.closed_at is null
        where j.status = 'open' group by j.id order by j.id`.execute(t.db)
    ).rows;

  it(`${BOARDS} boards fetched at once, meeting the same two openings in opposite orders, make one job per opening`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await sql`truncate boards, postings, jobs restart identity cascade`.execute(t.db);
      const boards = new RecordedBoards();
      const ids: string[] = [];
      for (let i = 0; i < BOARDS; i++) {
        const slug = `metabase-${i}`;
        ids.push(await addBoard(slug));
        const reply = metabase();
        boards.answer(urlOf(slug), i % 2 === 0 ? reply : reply.reverse());
      }

      const results = await Promise.allSettled(ids.map(fetcher(boards)));

      const failed = results.filter((r) => r.status === 'rejected');
      expect(failed, `round ${round}: ${String(failed.map((f) => f.reason))}`).toEqual([]);
      const fetched = results.map((r) => (r as PromiseFulfilledResult<FetchBoardResult>).value);
      expect(fetched.every((r) => r.outcome === 'fetched')).toBe(true);
      const sum = (key: 'attached' | 'jobsCreated') =>
        fetched.reduce((n, r) => n + (r.outcome === 'fetched' ? r[key] : 0), 0);
      expect(sum('attached')).toBe(2 * BOARDS);
      expect(sum('jobsCreated')).toBe(2);
      expect(await openJobs()).toEqual([
        { id: expect.any(String), postings: String(BOARDS) },
        { id: expect.any(String), postings: String(BOARDS) },
      ]);
      expect(await invariants()).toEqual({
        'open developer posting with no open job': 0,
        'open job with no open posting': 0,
        'key with two open jobs': 0,
      });
      expect(await t.db.selectFrom('jobs').select('id').execute()).toHaveLength(2);
    }
  });

  it('a board closing its posting of an opening while another board lists that opening for the first time leaves the listed one on an open job', async () => {
    for (let round = 0; round < 10; round++) {
      await sql`truncate boards, postings, jobs restart identity cascade`.execute(t.db);
      const boards = new RecordedBoards();
      const first = await addBoard('metabase');
      const second = await addBoard('metabase-two');
      boards.answer(urlOf('metabase'), metabase());
      const fetch = fetcher(boards);
      await fetch(first);
      // Now, at the same moment: the first board drops the analytics posting (its job may close),
      // and the second board lists the same opening for the first time (it may join that job).
      boards.answer(
        urlOf('metabase'),
        metabase().filter((p) => p.id !== ANALYTICS),
      );
      boards.answer(urlOf('metabase-two'), metabase());

      const results = await Promise.allSettled([fetch(first), fetch(second)]);

      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(await invariants()).toEqual({
        'open developer posting with no open job': 0,
        'open job with no open posting': 0,
        'key with two open jobs': 0,
      });
      const listed = await t.db
        .selectFrom('postings')
        .innerJoin('jobs', 'jobs.id', 'postings.job_id')
        .select(['jobs.status', 'jobs.description'])
        .where('postings.board_id', '=', second)
        .where('postings.external_id', '=', ANALYTICS)
        .executeTakeFirstOrThrow();
      expect(listed.status).toBe('open');
      expect(listed.description).not.toBeNull();
    }
  });
});
