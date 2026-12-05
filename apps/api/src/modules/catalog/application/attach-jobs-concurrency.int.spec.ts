import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../../../database/database.js';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { contentHash } from '../domain/content-hash.js';
import { codeTags } from '../domain/tagger/stored-tags.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { leverSource } from '../infrastructure/boards/lever.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselyPostingTags } from '../infrastructure/kysely-posting-tags.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import fixture from '../domain/dedup/__fixtures__/tune-pairs.json' with { type: 'json' };
import { attachToJobs, type PostingInHand } from './attach-jobs.js';
import { AiTagger } from './ai-tagger/ai-tagger.js';
import { AiTagPosting } from './ai-tag-posting.js';
import { FetchBoard, type FetchBoardResult } from './fetch-board.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';
import type { CatalogRepositories, CatalogStore } from './ports/catalog-store.js';
import type { TagModel } from './ports/tag-model.js';

// Recorded real reply (boards/__fixtures__): Lever metabase, 2026-09, two developer postings
// (Analytics Engineer, CI Engineer). Many boards of one company serve it at once, as when a company
// lists its openings on several boards and the worker fetches them together. Half the boards list
// the postings in the opposite order, so two fetches meet the two openings in opposite orders.
// Postgres, the repositories and the use case are real; each fetch is its own transaction on its
// own connection. The AI-tag jobs below use the same recorded postings; the model is the outside
// service, and here every call fails, so each job keeps the code tags and still attaches.

const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450';
const CI = 'ee8203b5-2cf7-4eae-afd6-3f9724761ad9';
/** The model is down: each AI-tag job keeps the code tags (fallback model_error). */
const downModel: TagModel = {
  name: 'claude-haiku-5-5',
  complete: async () => {
    throw new Error('claude timed out after 120000 ms');
  },
};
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
   * have one key each. One key may hold two open jobs (two openings with one title and place), but
   * not in these tests: their openings all have keys of their own, so a second open job for one key
   * here would be one opening twice.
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
  // Real postings (domain/dedup/__fixtures__/tune-pairs.json): one opening under two keys, joined
  // by "JR: 2026-8145" (tune pair2-063: Denver and Seattle), or by a sentence of its text naming
  // both places (tune pair-126: "based in Sioux Falls, SD; Sioux Center, IA; or Omaha, NE"). Each
  // board lists one of the two.
  it.each([
    ['one requisition', 'pair2-063', 'DigitalOcean'],
    ['one title in two places its text names', 'pair-126', 'Interstates'],
  ])(
    `${BOARDS} attaches at once of %s under two keys (tune %s, %s) make one job: the lock is per company, not per key`,
    async (_how, pairId, name) => {
      const { a: first, b: second } = fixture.pairs.find((p) => p.id === pairId)!;
      for (let round = 0; round < ROUNDS; round++) {
        await sql`truncate boards, postings, jobs restart identity cascade`.execute(t.db);
        const companyId = (
          await t.db
            .insertInto('companies')
            .values({ name })
            .returning('id')
            .executeTakeFirstOrThrow()
        ).id;
        const inHand: PostingInHand[] = [];
        for (let i = 0; i < BOARDS; i++) {
          const p = i % 2 === 0 ? first : second;
          const boardId = (
            await t.db
              .insertInto('boards')
              .values({
                company_id: companyId,
                ats: 'greenhouse',
                slug: `board-${i}`,
                state: 'active',
              })
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id;
          const input = {
            title: p.title,
            locationText: p.locationText,
            descriptionText: p.descriptionText,
          };
          const tags = codeTags(`v1:${p.externalId}`, input);
          const { id } = await t.db
            .insertInto('postings')
            .values({
              board_id: boardId,
              external_id: p.externalId,
              url: p.url,
              content_hash: `v1:${p.externalId}`,
              verdict: 'developer',
              verdict_reason: 'tune posting',
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          await new KyselyPostingTags(t.db).save([{ postingId: id, tags }], NOW);
          inHand.push({
            postingId: id,
            boardId,
            companyId,
            companyName: name,
            input,
            postedAt: null,
            tags,
          });
        }

        const results = await Promise.allSettled(
          inHand.map((posting) =>
            new KyselyCatalogStore(db).transaction((repos) =>
              attachToJobs(repos, { inHand: [posting], touched: [] }, NOW),
            ),
          ),
        );

        const failed = results.filter((r) => r.status === 'rejected');
        expect(failed, `round ${round}: ${String(failed.map((f) => f.reason))}`).toEqual([]);
        expect(await openJobs()).toEqual([{ id: expect.any(String), postings: String(BOARDS) }]);
        expect(await t.db.selectFrom('jobs').select('id').execute()).toHaveLength(1);
      }
    },
  );

  const aiTag = (job: AiTagJob) =>
    new AiTagPosting({
      store: new KyselyCatalogStore(db),
      tagger: new AiTagger(downModel),
      ledger: new KyselySpendLedger(db),
      clock,
      capUsd: 100,
    }).execute(job);

  /** The AI-tag job a fetch of this recorded posting would queue. */
  const aiJobFor = (postingId: string, raw: Raw): AiTagJob => {
    const parsed = leverSource.parse(raw, 'metabase');
    return {
      postingId,
      contentHash: contentHash(parsed),
      input: {
        title: parsed.title,
        locationText: parsed.locationText,
        descriptionText: parsed.descriptionText,
      },
      postedAt: parsed.postedAt?.toISOString() ?? null,
    };
  };

  it(`${BOARDS} AI-tag jobs at once, for one opening's postings on ${BOARDS} boards with no job yet, plus a fetch of another board, make one job`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await sql`truncate boards, postings, jobs, catalog_ai_spend restart identity cascade`.execute(
        t.db,
      );
      // Postings saved before they had a job: each board's analytics posting, with its code tags.
      const raw = metabase().find((p) => p.id === ANALYTICS)!;
      const parsed = leverSource.parse(raw, 'metabase');
      const hash = contentHash(parsed);
      const jobs: AiTagJob[] = [];
      for (let i = 0; i < BOARDS; i++) {
        const board = await addBoard(`metabase-${i}`);
        const { id } = await t.db
          .insertInto('postings')
          .values({
            board_id: board,
            external_id: ANALYTICS,
            url: parsed.url,
            content_hash: hash,
            verdict: 'developer',
            verdict_reason: 'data: "Analytics Engineer"',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await new KyselyPostingTags(t.db).save(
          [{ postingId: id, tags: codeTags(hash, parsed) }],
          NOW,
        );
        jobs.push(aiJobFor(id, raw));
      }
      const boards = new RecordedBoards().answer(urlOf('metabase-fetched'), metabase());
      const fetched = await addBoard('metabase-fetched');

      const results = await Promise.allSettled([...jobs.map(aiTag), fetcher(boards)(fetched)]);

      const failed = results.filter((r) => r.status === 'rejected');
      expect(failed, `round ${round}: ${String(failed.map((f) => f.reason))}`).toEqual([]);
      const analytics = await t.db
        .selectFrom('postings')
        .select('job_id')
        .distinct()
        .where('external_id', '=', ANALYTICS)
        .execute();
      expect(analytics).toHaveLength(1);
      expect(analytics[0]!.job_id).not.toBeNull();
      expect(await invariants()).toEqual({
        'open developer posting with no open job': 0,
        'open job with no open posting': 0,
        'key with two open jobs': 0,
      });
    }
  });

  it('a posting the AI worker attaches just after a fetch read the board, and that the fetch then makes a non-developer posting, leaves no empty open job', async () => {
    const board = await addBoard('metabase');
    const boards = new RecordedBoards().answer(urlOf('metabase'), metabase());
    await fetcher(boards)(board);
    // The CI posting as it was before the attach step: no job.
    await t.db
      .updateTable('postings')
      .set({ job_id: null })
      .where('external_id', '=', CI)
      .execute();
    await sql`delete from jobs where not exists (select 1 from postings p where p.job_id = jobs.id)`.execute(
      t.db,
    );
    const ci = await t.db
      .selectFrom('postings')
      .select('id')
      .where('external_id', '=', CI)
      .executeTakeFirstOrThrow();
    const reply = metabase();
    reply.find((p) => p.id === CI)!.text = 'Account Executive';
    boards.answer(urlOf('metabase'), reply);

    // The fetch's own store and repositories, real; the only addition is the moment the AI-tag job
    // runs: right after the fetch has read the board's open postings, before it writes anything.
    const real = new KyselyCatalogStore(db);
    const interleaved: CatalogStore = Object.assign(Object.create(real) as CatalogStore, {
      transaction: <T>(work: (repos: CatalogRepositories) => Promise<T>) =>
        real.transaction((repos) => {
          const postings = Object.create(repos.postings) as CatalogRepositories['postings'];
          postings.openOnBoard = async (id) => {
            const open = await repos.postings.openOnBoard(id);
            await aiTag(
              aiJobFor(
                ci.id,
                metabase().find((p) => p.id === CI)!,
              ),
            );
            return open;
          };
          return work({ ...repos, postings });
        }),
    });
    const result = await new FetchBoard({
      store: interleaved,
      sources: boardSources,
      http: boards,
      clock,
      aiTaggerVersion: null,
    }).execute(board);

    expect(result).toMatchObject({ outcome: 'fetched', changed: 1, jobsClosed: 1 });
    const posting = await t.db
      .selectFrom('postings')
      .select(['verdict', 'job_id'])
      .where('id', '=', ci.id)
      .executeTakeFirstOrThrow();
    expect(posting).toEqual({ verdict: 'not_developer', job_id: null });
    expect(await invariants()).toEqual({
      'open developer posting with no open job': 0,
      'open job with no open posting': 0,
      'key with two open jobs': 0,
    });
  });
});
