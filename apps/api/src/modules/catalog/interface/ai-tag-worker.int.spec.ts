import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../../config/config.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { WorkerModule } from '../../../worker.module.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { loadPlatformConfig } from '../../platform/interface/platform.config.js';
import { readPrompt, titlePrompt } from '../application/ai-tagger/prompts.js';
import { DAILY_FETCH_QUEUE } from '../application/daily-fetch.js';
import { FETCH_BOARD_QUEUE, type FetchBoardJob } from '../application/fetch-board.js';
import { AI_TAG_QUEUE } from '../application/ports/ai-tag-queue.js';
import type { ModelPrompt, ModelReply, TagModel } from '../application/ports/tag-model.js';
import { CODE_TAGGER_VERSION } from '../domain/tagger/stored-tags.js';
import { loadCatalogConfig } from './catalog.config.js';
import { CATALOG_HTTP_CLIENT, CATALOG_TAG_MODEL } from './catalog-worker.module.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// Recorded real board replies: Lever metabase (Analytics Engineer, CI Engineer) and Greenhouse
// GitLab (AI Engineer, AI Transformation Owner), 2026-09. The model is the other outside service:
// it is stood in for by the hand-written replies below, each quoting the posting's own title.
const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';
const ROLES: Record<string, string> = {
  'Analytics Engineer': 'data',
  'CI Engineer': 'devops_platform_sre',
  'AI Engineer': 'ai_engineer',
  'AI Transformation Owner, CRO': 'not_developer',
};
const AI_VERSION = `${CODE_TAGGER_VERSION}+claude-haiku-5-5/prompt-v4`;
const COST = 0.001;

/** Hand-written replies: "yes" to every title check, and a read that tags the role from the title. */
class StandInModel implements TagModel {
  readonly name = 'claude-haiku-5-5';
  /** Postings whose full read was asked for, by title. */
  readonly reads: string[] = [];
  private gate: Promise<void> = Promise.resolve();
  private release = () => {};

  /** Holds every call until `open`, so the test can see who got past the cap check meanwhile. */
  hold(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }
  open(): void {
    this.release();
  }

  async complete(prompt: ModelPrompt): Promise<ModelReply> {
    await this.gate;
    const usage = { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 50, costUsd: COST };
    const title = Object.keys(ROLES).find(
      (t) => prompt.user === titlePrompt(t).user || prompt.user.includes(`Title: ${t}\n`),
    );
    if (title === undefined) throw new Error('a posting this stand-in does not know');
    if (prompt.system === titlePrompt(title).system) {
      return { content: '{"developer":"yes"}', usage };
    }
    expect(prompt.system).toBe(
      readPrompt({ title, locationText: null, descriptionText: '' }).system,
    );
    this.reads.push(title);
    return {
      content: JSON.stringify({
        role: { value: ROLES[title], quote: title },
        level: { value: 'not_stated', quote: null },
        yearsMin: { value: 'not_stated', quote: null },
        arrangement: { value: 'not_stated', quote: null },
        countries: { value: 'not_stated', quote: null },
        skills: [],
      }),
      usage,
    };
  }
}

const env = (url: string, extra: Record<string, string> = {}) => ({
  DATABASE_URL: url,
  NODE_ENV: 'test',
  ...extra,
});

describe(
  'the worker tags postings with the AI tagger, under the daily cap',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let workers: INestApplicationContext[] = [];
    let model: StandInModel;
    const boards = new RecordedBoards()
      .answer(METABASE_URL, boardFixture('lever-metabase-2026-09.json'))
      .answer(GITLAB_URL, boardFixture('greenhouse-gitlab-2026-09.json'));

    beforeEach(async () => {
      t = await createTestDatabase();
      model = new StandInModel();
      const { id: companyId } = await t.db
        .insertInto('companies')
        .values({ name: 'Metabase' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await t.db
        .insertInto('boards')
        .values([
          { company_id: companyId, ats: 'lever', slug: 'metabase', state: 'active' },
          { company_id: companyId, ats: 'greenhouse', slug: 'gitlab', state: 'active' },
        ])
        .execute();
    });
    afterEach(async () => {
      for (const w of workers) await w.close();
      workers = [];
      await t?.destroy();
    });

    const startWorker = async (vars: Record<string, string>) => {
      const e = env(t.url, { QUEUE_POLLING_SECONDS: '0.5', ...vars });
      const worker = await Test.createTestingModule({
        imports: [WorkerModule.forRoot(loadConfig(e), loadPlatformConfig(e), loadCatalogConfig(e))],
      })
        .overrideProvider(CATALOG_HTTP_CLIENT)
        .useValue(boards)
        .overrideProvider(CATALOG_TAG_MODEL)
        .useValue(model)
        .compile();
      await worker.init();
      workers.push(worker);
      return worker;
    };

    const tags = () =>
      t.db
        .selectFrom('posting_tags')
        .select(['posting_id', 'tagger_version', 'role', 'ai_path', 'ai_fallback'])
        .execute();
    const spend = () =>
      t.db.selectFrom('catalog_ai_spend').select(['cost_usd', 'reserved_usd']).execute();
    const aiJobs = async () =>
      (
        await sql<{ state: string; start_after: Date }>`
        select state, start_after from pgboss.job where name = ${AI_TAG_QUEUE}`.execute(t.db)
      ).rows;

    it('after the daily fetch, every posting gets the AI tags and each read is recorded against the day', async () => {
      const worker = await startWorker({
        CATALOG_AI_TAGGER: 'claude-cli',
        CATALOG_AI_DAILY_USD: '1',
      });
      await worker.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});

      const rows = await waitFor(async () => {
        const r = await tags();
        return r.length === 4 && r.every((x) => x.tagger_version === AI_VERSION) ? r : undefined;
      });
      expect(rows.map((r) => r.role).sort()).toEqual(
        ['ai_engineer', 'data', 'devops_platform_sre', 'not_developer'].sort(),
      );
      expect(rows.every((r) => r.ai_fallback === null)).toBe(true);
      const spent = await spend();
      expect(spent).toHaveLength(4);
      expect(spent.every((s) => s.cost_usd !== null)).toBe(true);
    });

    it('with the AI tagger off (the default) the fetch stores code tags and no AI job is queued or run', async () => {
      const worker = await startWorker({});
      await worker.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});
      const rows = await waitFor(async () => {
        const r = await tags();
        return r.length === 4 ? r : undefined;
      });
      expect(rows.every((r) => r.tagger_version === CODE_TAGGER_VERSION)).toBe(true);
      await new Promise((r) => setTimeout(r, 1500));
      expect(model.reads).toEqual([]);
      expect(await spend()).toEqual([]);
      const queues = await sql<{ name: string }>`select name from pgboss.queue`.execute(t.db);
      expect(queues.rows.map((q) => q.name)).not.toContain(AI_TAG_QUEUE);
    });

    it('a backfill fetch sent to the worker tags postings first seen while the tagger was off', async () => {
      const off = await startWorker({});
      await off.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});
      await waitFor(async () => ((await tags()).length === 4 ? true : undefined));
      await off.close();
      workers = workers.filter((w) => w !== off);

      const on = await startWorker({ CATALOG_AI_TAGGER: 'claude-cli', CATALOG_AI_DAILY_USD: '1' });
      const boardIds = (await t.db.selectFrom('boards').select('id').execute()).map((b) => b.id);
      for (const boardId of boardIds) {
        await on.get<JobQueue>(JOB_QUEUE).send<FetchBoardJob>(FETCH_BOARD_QUEUE, {
          boardId,
          aiBackfillSince: '2026-01-01T00:00:00.000Z',
        });
      }
      const rows = await waitFor(async () => {
        const r = await tags();
        return r.every((x) => x.tagger_version === AI_VERSION) ? r : undefined;
      });
      expect(rows).toHaveLength(4);
    });

    it('two workers at the cap edge: only the reads the cap holds are made, and the rest wait for tomorrow', async () => {
      // $0.01 holds two reservations of $0.005; four postings, and four job slots across two workers.
      model.hold();
      const vars = {
        CATALOG_AI_TAGGER: 'claude-cli',
        CATALOG_AI_DAILY_USD: '0.01',
        CATALOG_AI_CONCURRENCY: '2',
      };
      const first = await startWorker(vars);
      await startWorker(vars);
      await first.get<JobQueue>(JOB_QUEUE).send(DAILY_FETCH_QUEUE, {});

      // Two postings get past the cap and wait in the model; the other two are put off to tomorrow.
      await waitFor(async () => {
        const jobs = await aiJobs();
        const tomorrow = jobs.filter((j) => j.state === 'created' && j.start_after > new Date());
        return tomorrow.length === 2 && (await spend()).length === 2 ? true : undefined;
      });
      model.open();
      const settled = await waitFor(async () => {
        const s = await spend();
        return s.length === 2 && s.every((x) => x.cost_usd !== null) ? s : undefined;
      });
      await new Promise((r) => setTimeout(r, 1500));

      expect(new Set(model.reads).size).toBeLessThanOrEqual(2);
      expect((await spend()).length).toBe(2);
      expect(settled.reduce((sum, s) => sum + Number(s.reserved_usd), 0)).toBeLessThanOrEqual(0.01);
      const rows = await tags();
      expect(rows.filter((r) => r.ai_fallback === 'over_cap')).toHaveLength(2);
      expect(rows.filter((r) => r.tagger_version === AI_VERSION)).toHaveLength(2);
    });
  },
);
