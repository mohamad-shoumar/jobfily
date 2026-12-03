import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PgBossJobQueue } from '../../platform/infrastructure/pg-boss-job-queue.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { EnqueueAiBackfill } from './ai-backfill.js';
import { FETCH_BOARD_QUEUE, FetchBoard, type FetchBoardJob } from './fetch-board.js';

// Recorded real replies: Lever metabase (2 developer postings) and Greenhouse GitLab (an AI Engineer
// and a non-developer posting), 2026-09. Postgres, pg-boss and the use cases are real.
const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';
const AI_VERSION = 'code-v1+claude-haiku-5-5/prompt-v4';
const NOW = new Date('2026-12-03T09:00:00Z');

describe('EnqueueAiBackfill: recent postings the model has not read', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let queue: PgBossJobQueue;
  let metabase: string;
  let gitlab: string;
  const clock: Clock = { now: () => new Date(NOW) };

  beforeAll(async () => {
    t = await createTestDatabase();
    queue = new PgBossJobQueue({
      databaseUrl: t.url,
      role: 'api',
      poolSize: 2,
      queue: { pollingSeconds: 1, superviseSeconds: 60 },
      onError: () => {},
    });
    // Starts pg-boss, so its tables exist before a test reads them.
    await queue.sendKeyed('test.start', {}, { key: 'start' });
  });
  afterAll(async () => {
    await queue?.stop();
    await t?.destroy();
  });

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
    await sql`delete from pgboss.job where name = ${FETCH_BOARD_QUEUE}`.execute(t.db);
    const { id: companyId } = await t.db
      .insertInto('companies')
      .values({ name: 'Metabase' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const insert = async (ats: 'lever' | 'greenhouse', slug: string) =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id: companyId, ats, slug, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    metabase = await insert('lever', 'metabase');
    gitlab = await insert('greenhouse', 'gitlab');
    const boards = new RecordedBoards()
      .answer(METABASE_URL, boardFixture('lever-metabase-2026-09.json'))
      .answer(GITLAB_URL, boardFixture('greenhouse-gitlab-2026-09.json'));
    const fetch = new FetchBoard({
      store: new KyselyCatalogStore(t.db),
      sources: boardSources,
      http: boards,
      clock,
      aiTaggerVersion: null,
    });
    await fetch.execute(metabase);
    await fetch.execute(gitlab);
    // Metabase's postings were first seen 40 days ago; GitLab's 2 and 5 days ago.
    await t.db
      .updateTable('postings')
      .set({ first_seen: new Date('2026-10-24T02:00:00Z') })
      .where('board_id', '=', metabase)
      .execute();
    await sql`update postings set first_seen = ${new Date('2026-12-01T02:00:00Z')}
      where board_id = ${gitlab} and id = (select min(id) from postings where board_id = ${gitlab})`.execute(
      t.db,
    );
    await sql`update postings set first_seen = ${new Date('2026-11-28T02:00:00Z')}
      where board_id = ${gitlab} and id = (select max(id) from postings where board_id = ${gitlab})`.execute(
      t.db,
    );
  });

  const backfill = () =>
    new EnqueueAiBackfill({
      postings: new KyselyCatalogStore(t.db).postings,
      fetchQueue: new JobQueueFetchQueue(queue),
      clock,
      aiVersion: AI_VERSION,
    });

  const fetchJobs = async () =>
    (
      await sql<{ data: FetchBoardJob }>`
        select data from pgboss.job where name = ${FETCH_BOARD_QUEUE} order by created_on`.execute(
        t.db,
      )
    ).rows.map((r) => r.data);

  it('a dry run counts the open postings first seen in the last N days, by verdict, with a cost estimate, and queues nothing', async () => {
    const plan = await backfill().execute({ days: 30, dryRun: true });
    expect(plan.since).toEqual(new Date('2026-11-03T09:00:00Z'));
    expect(plan.boards).toBe(1);
    expect(plan.developer + plan.notDeveloper).toBe(2);
    // $1.12 per 1,000 full reads, $0.23 per 1,000 title checks (evals/tagger/README.md, prompt v4).
    expect(plan.estimateUsd).toBeCloseTo(
      (plan.developer * 1.12 + plan.notDeveloper * 0.23) / 1000,
      9,
    );
    expect(plan.queued).toBe(0);
    expect(await fetchJobs()).toEqual([]);
  });

  it('a real run queues one backfill fetch per board that has such postings, the board with the newest posting first', async () => {
    const plan = await backfill().execute({ days: 60, dryRun: false });
    expect(plan.boards).toBe(2);
    expect(plan.queued).toBe(2);
    expect(await fetchJobs()).toEqual([
      { boardId: gitlab, aiBackfillSince: '2026-10-04T09:00:00.000Z' },
      { boardId: metabase, aiBackfillSince: '2026-10-04T09:00:00.000Z' },
    ]);
  });

  it('postings the model already read at their current content, and closed ones, are not counted', async () => {
    const ids = (
      await t.db.selectFrom('postings').select('id').where('board_id', '=', gitlab).execute()
    ).map((r) => r.id);
    await t.db
      .updateTable('posting_tags')
      .set({ tagger_version: AI_VERSION, ai_path: 'full_read' })
      .where('posting_id', '=', ids[0]!)
      .execute();
    await t.db
      .updateTable('postings')
      .set({ closed_at: new Date('2026-12-02T02:00:00Z') })
      .where('id', '=', ids[1]!)
      .execute();
    expect(await backfill().execute({ days: 30, dryRun: true })).toMatchObject({
      boards: 0,
      developer: 0,
      notDeveloper: 0,
    });
  });

  it('a posting whose model call failed, or that waited on the cap, is counted again', async () => {
    const ids = (
      await t.db.selectFrom('postings').select('id').where('board_id', '=', gitlab).execute()
    ).map((r) => r.id);
    await t.db
      .updateTable('posting_tags')
      .set({
        tagger_version: AI_VERSION,
        ai_path: 'full_read',
        ai_fallback: 'model_error',
        ai_fallback_detail: 'TagModelError: claude timed out after 120000 ms',
      })
      .where('posting_id', '=', ids[0]!)
      .execute();
    await t.db
      .updateTable('posting_tags')
      .set({ ai_fallback: 'over_cap', ai_fallback_detail: 'the daily spend cap was reached' })
      .where('posting_id', '=', ids[1]!)
      .execute();
    const plan = await backfill().execute({ days: 30, dryRun: true });
    expect(plan.developer + plan.notDeveloper).toBe(2);
  });
});
