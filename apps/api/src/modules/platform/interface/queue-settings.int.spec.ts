import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

interface InstanceRow {
  schedule: boolean;
  supervise: boolean;
  config: { superviseIntervalSeconds?: number; monitorIntervalSeconds?: number };
  workers: { queue: string; pollingIntervalSeconds: number | null }[];
}

/**
 * pg-boss's own instance registry (pgboss.instance) records how each running pg-boss was set up,
 * so this reads the settings the real processes run with, not what our option builder returns.
 */
describe(
  'the settings pg-boss runs with, as the api and worker start with no queue variables set',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let api: INestApplication;
    let worker: INestApplicationContext;

    beforeAll(async () => {
      t = await createTestDatabase();
      api = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test', PING_ROUTE: 'on' });
      await api.init();
      // The api starts pg-boss on its first send.
      await request(api.getHttpServer()).post('/queue/ping').send({}).expect(202);
      worker = await createWorker({ DATABASE_URL: t.url, NODE_ENV: 'test' });
    });
    afterAll(async () => {
      await worker?.close();
      await api?.close();
      await t?.destroy();
    });

    const instances = async () =>
      (
        await sql<InstanceRow>`
          select schedule, supervise, config, workers from pgboss.instance
          where stopped_on is null`.execute(t.db)
      ).rows;

    it('only the worker registers: it schedules and runs maintenance every 60 s; the api has no heartbeat row', async () => {
      const rows = await instances();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        schedule: true,
        supervise: true,
        config: { superviseIntervalSeconds: 60, monitorIntervalSeconds: 60 },
      });
    });

    it('the worker polls the ping queue every 30 s by default', async () => {
      // The registry lists a process's workers from its next heartbeat (every 30 s).
      const ping = await waitFor(async () => {
        const rows = await instances();
        return rows[0]?.workers.find((w) => w.queue === 'ping');
      }, 45_000);
      expect(ping.pollingIntervalSeconds).toBe(30);
    });
  },
);
