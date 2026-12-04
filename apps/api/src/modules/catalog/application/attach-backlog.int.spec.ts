import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PgBossJobQueue } from '../../platform/infrastructure/pg-boss-job-queue.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { EnqueueAttachBacklog } from './attach-backlog.js';
import { FETCH_BOARD_QUEUE, FetchBoard, type FetchBoardJob } from './fetch-board.js';

// Recorded real replies: Lever metabase (2 developer postings) and Greenhouse GitLab (an AI Engineer
// and a non-developer posting), 2026-09. Postgres, pg-boss and the use cases are real. The backlog is
// the catalog as it was before the attach step existed: postings and their tags, and no jobs.
const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';
const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450';
const NOW = new Date('2026-12-03T09:00:00Z');

describe(
  'EnqueueAttachBacklog: developer postings that have no job yet',
  { timeout: 60_000 },
  () => {
    let t: TestDatabase;
    let queue: PgBossJobQueue;
    let metabase: string;
    let gitlab: string;
    let fetch: FetchBoard;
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
      const company = async (name: string) =>
        (
          await t.db
            .insertInto('companies')
            .values({ name })
            .returning('id')
            .executeTakeFirstOrThrow()
        ).id;
      const board = async (companyId: string, ats: 'lever' | 'greenhouse', slug: string) =>
        (
          await t.db
            .insertInto('boards')
            .values({ company_id: companyId, ats, slug, state: 'active' })
            .returning('id')
            .executeTakeFirstOrThrow()
        ).id;
      metabase = await board(await company('Metabase'), 'lever', 'metabase');
      gitlab = await board(await company('GitLab'), 'greenhouse', 'gitlab');
      fetch = new FetchBoard({
        store: new KyselyCatalogStore(t.db),
        sources: boardSources,
        http: new RecordedBoards()
          .answer(METABASE_URL, boardFixture('lever-metabase-2026-09.json'))
          .answer(GITLAB_URL, boardFixture('greenhouse-gitlab-2026-09.json')),
        clock,
        aiTaggerVersion: null,
      });
      await fetch.execute(metabase);
      await fetch.execute(gitlab);
      await t.db.updateTable('postings').set({ job_id: null }).execute();
      await t.db.deleteFrom('jobs').execute();
    });

    const catchUp = () =>
      new EnqueueAttachBacklog({
        postings: new KyselyCatalogStore(t.db).postings,
        fetchQueue: new JobQueueFetchQueue(queue),
      });

    const fetchJobs = async () =>
      (
        await sql<{ data: FetchBoardJob }>`
        select data from pgboss.job where name = ${FETCH_BOARD_QUEUE} order by created_on`.execute(
          t.db,
        )
      ).rows.map((r) => r.data);

    it('a dry run counts the open developer postings with no job, by board, and queues nothing', async () => {
      expect(await catchUp().execute({ dryRun: true })).toEqual({
        boards: 2,
        postings: 3,
        unjudged: 0,
        queued: 0,
      });
      expect(await fetchJobs()).toEqual([]);
    });

    it('a real run queues one fetch per such board, since only a fetch has the text the key is made from', async () => {
      expect(await catchUp().execute({ dryRun: false })).toEqual({
        boards: 2,
        postings: 3,
        unjudged: 0,
        queued: 2,
      });
      expect((await fetchJobs()).map((j) => j.boardId).sort()).toEqual([metabase, gitlab].sort());
    });

    it('once the queued fetches have run, a second run finds nothing and queues nothing', async () => {
      await catchUp().execute({ dryRun: false });
      for (const job of await fetchJobs()) await fetch.execute(job.boardId);
      await sql`delete from pgboss.job where name = ${FETCH_BOARD_QUEUE}`.execute(t.db);
      const jobs = await t.db.selectFrom('jobs').select('id').execute();
      expect(jobs).toHaveLength(3);

      expect(await catchUp().execute({ dryRun: false })).toEqual({
        boards: 0,
        postings: 0,
        unjudged: 0,
        queued: 0,
      });
      expect(await fetchJobs()).toEqual([]);
      expect(await t.db.selectFrom('jobs').select('id').execute()).toEqual(jobs);
    });

    /** The catalog as an older attach step left it: jobs, and no prints. */
    const attachedByOldRule = async () => {
      for (const board of [metabase, gitlab]) await fetch.execute(board);
      await t.db
        .updateTable('postings')
        .set({
          dedup_key: null,
          text_sketch: null,
          requisitions: null,
          places: null,
          named_places: null,
        })
        .execute();
    };

    it('developer postings on a job but with no print (attached by an older rule) are counted apart, and their boards queued, so the pair rule judges them again', async () => {
      await attachedByOldRule();
      expect(await catchUp().execute({ dryRun: true })).toEqual({
        boards: 2,
        postings: 0,
        unjudged: 3,
        queued: 0,
      });
      expect(await fetchJobs()).toEqual([]);
      expect(await catchUp().execute({ dryRun: false })).toMatchObject({ boards: 2, queued: 2 });
      expect((await fetchJobs()).map((j) => j.boardId).sort()).toEqual([metabase, gitlab].sort());
    });

    it('migration 0011 (new print formats) clears every print: the postings it judged are counted again, keep their jobs meanwhile, and are judged by the next fetch', async () => {
      for (const board of [metabase, gitlab]) await fetch.execute(board);
      expect(await catchUp().execute({ dryRun: true })).toMatchObject({ unjudged: 0 });
      const jobs = await t.db.selectFrom('jobs').selectAll().orderBy('id').execute();
      const migrator = new Migrator({
        db: t.db,
        provider: new SqlFileMigrationProvider(MIGRATIONS_DIR),
      });
      expect((await migrator.migrateTo('0010_mcp_oauth')).error).toBeUndefined();
      await migrateToLatest(t.db);

      expect(await catchUp().execute({ dryRun: false })).toEqual({
        boards: 2,
        postings: 0,
        unjudged: 3,
        queued: 2,
      });
      expect(await t.db.selectFrom('jobs').selectAll().orderBy('id').execute()).toEqual(jobs);
      for (const job of await fetchJobs()) await fetch.execute(job.boardId);
      await sql`delete from pgboss.job where name = ${FETCH_BOARD_QUEUE}`.execute(t.db);
      expect(await catchUp().execute({ dryRun: true })).toMatchObject({ unjudged: 0 });
      expect(await t.db.selectFrom('jobs').selectAll().orderBy('id').execute()).toEqual(jobs);
    });

    it('once those fetches have run, a second run finds nothing, and the jobs are as they were', async () => {
      await attachedByOldRule();
      const jobs = await t.db.selectFrom('jobs').selectAll().orderBy('id').execute();
      await catchUp().execute({ dryRun: false });
      for (const job of await fetchJobs()) await fetch.execute(job.boardId);
      await sql`delete from pgboss.job where name = ${FETCH_BOARD_QUEUE}`.execute(t.db);

      expect(await catchUp().execute({ dryRun: false })).toEqual({
        boards: 0,
        postings: 0,
        unjudged: 0,
        queued: 0,
      });
      expect(await t.db.selectFrom('jobs').selectAll().orderBy('id').execute()).toEqual(jobs);
    });

    it('a developer posting with no role tag, which never gets a job, is never counted', async () => {
      await attachedByOldRule();
      await t.db.updateTable('posting_tags').set({ role: null }).execute();
      expect(await catchUp().execute({ dryRun: true })).toEqual({
        boards: 0,
        postings: 0,
        unjudged: 0,
        queued: 0,
      });
    });

    it('closed postings, postings on a dead board and non-developer postings are not counted', async () => {
      await t.db
        .updateTable('postings')
        .set({ closed_at: NOW })
        .where('external_id', '=', ANALYTICS)
        .execute();
      await t.db.updateTable('boards').set({ state: 'dead' }).where('id', '=', gitlab).execute();
      expect(await catchUp().execute({ dryRun: true })).toEqual({
        boards: 1,
        postings: 1,
        unjudged: 0,
        queued: 0,
      });
    });
  },
);
