import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../../config/config.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { WorkerModule } from '../../../worker.module.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { loadPlatformConfig } from '../../platform/interface/platform.config.js';
import { DAILY_FETCH_QUEUE } from '../application/daily-fetch.js';
import { CATALOG_HTTP_CLIENT } from './catalog-worker.module.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';

// The real worker process (NestJS wiring, pg-boss, Postgres); only the job boards are played back
// from recorded real replies.
describe(
  'catalog.daily-fetch through pg-boss: one fetch job per active board',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let worker: TestingModule | undefined;
    const boards = new RecordedBoards()
      .answer(METABASE_URL, boardFixture('lever-metabase-2026-09.json'))
      .answer(GITLAB_URL, boardFixture('greenhouse-gitlab-2026-09.json'));

    beforeAll(async () => {
      t = await createTestDatabase();
    });
    afterAll(async () => {
      await worker?.close();
      await t?.destroy();
    });

    it('fetches every active board, skips a candidate board, and records each fetch on its board', async () => {
      const { id: companyId } = await t.db
        .insertInto('companies')
        .values({ name: 'Metabase' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const insertBoard = async (
        ats: 'lever' | 'greenhouse',
        slug: string,
        state: 'active' | 'candidate',
      ) =>
        (
          await t.db
            .insertInto('boards')
            .values({ company_id: companyId, ats, slug, state })
            .returning('id')
            .executeTakeFirstOrThrow()
        ).id;
      const metabase = await insertBoard('lever', 'metabase', 'active');
      const gitlab = await insertBoard('greenhouse', 'gitlab', 'active');
      const candidate = await insertBoard('greenhouse', 'not-yet-checked', 'candidate');

      worker = await Test.createTestingModule({
        imports: [
          WorkerModule.forRoot(
            loadConfig({ DATABASE_URL: t.url, NODE_ENV: 'test' }),
            loadPlatformConfig({ QUEUE_POLLING_SECONDS: '1' }),
          ),
        ],
      })
        .overrideProvider(CATALOG_HTTP_CLIENT)
        .useValue(boards)
        .compile();
      await worker.init();

      await worker.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});

      const fetched = await waitFor(async () => {
        const rows = await t.db
          .selectFrom('boards')
          .select(['id', 'last_fetched_at'])
          .where('last_fetched_at', 'is not', null)
          .execute();
        return rows.length === 2 ? rows : undefined;
      });
      expect(fetched.map((b) => b.id).sort()).toEqual([metabase, gitlab].sort());

      const postings = await t.db
        .selectFrom('postings')
        .select(['board_id'])
        .where('closed_at', 'is', null)
        .execute();
      expect(postings.filter((p) => p.board_id === metabase)).toHaveLength(2);
      expect(postings.filter((p) => p.board_id === gitlab)).toHaveLength(2);
      expect(postings.filter((p) => p.board_id === candidate)).toHaveLength(0);
      expect(boards.requests.sort()).toEqual([GITLAB_URL, METABASE_URL].sort());
    });

    it('with the default 30 s polling, 30 boards are fetched in seconds: the fetch queue drains its backlog instead of waiting 30 s after each board', async () => {
      const db = await createTestDatabase();
      let drainer: TestingModule | undefined;
      try {
        const { id: companyId } = await db.db
          .insertInto('companies')
          .values({ name: 'GitLab' })
          .returning('id')
          .executeTakeFirstOrThrow();
        await db.db
          .insertInto('boards')
          .values(
            Array.from({ length: 30 }, (_, i) => ({
              company_id: companyId,
              ats: 'greenhouse' as const,
              slug: `gitlab${i}`,
              state: 'active' as const,
            })),
          )
          .execute();
        const many = new RecordedBoards();
        for (let i = 0; i < 30; i++)
          many.answer(
            `https://boards-api.greenhouse.io/v1/boards/gitlab${i}/jobs?content=true`,
            boardFixture('greenhouse-gitlab-2026-09.json'),
          );

        drainer = await Test.createTestingModule({
          imports: [
            WorkerModule.forRoot(
              loadConfig({ DATABASE_URL: db.url, NODE_ENV: 'test' }),
              // The production polling; maintenance every second, so the waiting count is read soon.
              loadPlatformConfig({ QUEUE_POLLING_SECONDS: '30', QUEUE_SUPERVISE_SECONDS: '1' }),
            ),
          ],
        })
          .overrideProvider(CATALOG_HTTP_CLIENT)
          .useValue(many)
          .compile();
        await drainer.init();
        await drainer.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});

        // Without draining: one board every 30 s, 15 minutes in all.
        const fetched = await waitFor(async () => {
          const rows = await db.db
            .selectFrom('boards')
            .select('id')
            .where('last_fetched_at', 'is not', null)
            .execute();
          return rows.length === 30 ? rows : undefined;
        }, 75_000);
        expect(fetched).toHaveLength(30);
      } finally {
        await drainer?.close();
        await db.destroy();
      }
    });
  },
);
