import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { HealthResponse } from '@jobfily/shared';
import { sql } from 'kysely';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

async function waitFor<T>(
  what: () => string,
  read: () => Promise<T | undefined>,
  timeoutMs: number,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`${what()}: not after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * The longest a job may stay with a dead worker before another worker runs it again: the job's
 * 30 s heartbeat going stale, plus one maintenance pass and one poll (1 s each here), plus slack
 * for a busy machine. Before the heartbeat was set, a dead worker's job waited out pg-boss's
 * 15 minute expiry.
 */
const PICKED_UP_AGAIN_WITHIN_MS = 45_000;

/** The worker's own settings in this test: a poll and a maintenance pass every second. */
const workerEnv = (url: string) => ({
  DATABASE_URL: url,
  NODE_ENV: 'test',
  QUEUE_POLLING_SECONDS: '1',
  QUEUE_SUPERVISE_SECONDS: '1',
});

// pg-boss installs its schema on first use, which is slow on a busy machine.
describe(
  'a worker process killed with SIGKILL mid-job: another worker runs the job again within a bounded time',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let api: INestApplication;
    let child: ChildProcess | undefined;
    let childLog = '';
    let second: INestApplicationContext | undefined;
    let lock: pg.Client | undefined;

    beforeAll(async () => {
      t = await createTestDatabase();
      api = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test', PING_ROUTE: 'on' });
      await api.init();
    });
    afterAll(async () => {
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await lock?.end().catch(() => undefined);
      await second?.close();
      await api?.close();
      await t?.destroy();
    });

    /** Handler runs stuck writing to app_meta behind the test's lock, the killed one included. */
    const blockedWriters = async (): Promise<number> => {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and query ilike '%app_meta%'`.execute(
        t.db,
      );
      return rows[0]!.n;
    };

    const jobRow = async (id: string) => {
      const { rows } = await sql<{
        state: string;
        retry_count: number;
        retry_limit: number;
        expire_seconds: number;
        heartbeat_seconds: number | null;
      }>`
        select state, retry_count, retry_limit, expire_seconds, heartbeat_seconds
        from pgboss.job where id = ${id}::uuid`.execute(t.db);
      return rows[0];
    };

    it('the job stays active after the kill, is run again within the bound, and completes with its answer stored', async () => {
      // Hold app_meta so the handler is mid-job (waiting on its write) when its process dies.
      lock = new pg.Client({ connectionString: t.url });
      await lock.connect();
      await lock.query('begin');
      await lock.query('lock table app_meta in share mode');

      const res = await request(api.getHttpServer()).post('/queue/ping').send({}).expect(202);
      const jobId: string = res.body.jobId;

      // The real worker entry point, in its own process, so it can die the way a crash does.
      child = spawn(
        process.execPath,
        ['--import', '@swc-node/register/esm-register', 'src/main.worker.ts'],
        {
          cwd: apiDir,
          env: { PATH: process.env.PATH ?? '', ...workerEnv(t.url) },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child.stdout?.on('data', (chunk) => (childLog += String(chunk)));
      child.stderr?.on('data', (chunk) => (childLog += String(chunk)));

      await waitFor(
        () => `the child worker reaching the write (its log: ${childLog.slice(-2000)})`,
        async () => ((await blockedWriters()) === 1 ? true : undefined),
        30_000,
      );
      const running = await jobRow(jobId);
      expect(running).toMatchObject({ state: 'active', retry_count: 0 });

      const exited = new Promise((resolve) => child!.once('exit', resolve));
      child.kill('SIGKILL');
      await exited;
      const killedAt = Date.now();
      // A real crash hands nothing back: the job is still active, owned by a process that is gone.
      expect((await jobRow(jobId))?.state).toBe('active');

      second = await createWorker(workerEnv(t.url));

      await waitFor(
        () => 'the second worker running the job again',
        async () => {
          const row = await jobRow(jobId);
          return row?.state === 'active' && row.retry_count === 1 ? row : undefined;
        },
        PICKED_UP_AGAIN_WITHIN_MS,
      );
      expect(Date.now() - killedAt).toBeLessThan(PICKED_UP_AGAIN_WITHIN_MS);

      // Let the writes through: the retry's, and the dead attempt's, which Postgres still holds.
      await lock.query('rollback');
      const done = await waitFor(
        () => 'the job completing',
        async () => {
          const row = await jobRow(jobId);
          return row?.state === 'completed' ? row : undefined;
        },
        20_000,
      );
      expect(done.retry_count).toBe(1);
      // Chosen on purpose (PgBossJobQueue): the heartbeat notices a crash; expiry bounds a hung
      // handler; two retries after the first try.
      expect(done).toMatchObject({ heartbeat_seconds: 30, expire_seconds: 900, retry_limit: 2 });
      await waitFor(
        () => 'every write landing',
        async () => ((await blockedWriters()) === 0 ? true : undefined),
        20_000,
      );

      const health = HealthResponse.parse(
        (await request(api.getHttpServer()).get('/health').expect(200)).body,
      );
      expect(health.queueRoundTrip?.jobId).toBe(jobId);
    });
  },
);
