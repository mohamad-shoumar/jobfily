import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import type { PgBossJobQueue } from '../infrastructure/pg-boss-job-queue.js';
import { JOB_QUEUE } from './job-queue.module.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// pg-boss installs its schema on first use, which is slow on a busy machine.
describe('finished queue jobs are kept 1 day (data rule 1)', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let api: INestApplication;
  let worker: INestApplicationContext;

  beforeAll(async () => {
    t = await createTestDatabase();
    api = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test', PING_ROUTE: 'on' });
    await api.init();
    worker = await createWorker({
      DATABASE_URL: t.url,
      NODE_ENV: 'test',
      QUEUE_POLLING_SECONDS: '1',
    });
  });
  afterAll(async () => {
    await worker?.close();
    await api?.close();
    await t?.destroy();
  });

  const ping = async (): Promise<string> =>
    (await request(api.getHttpServer()).post('/queue/ping').send({}).expect(202)).body.jobId;

  it('maintenance removes a job finished 25 hours ago and keeps one finished 23 hours ago', async () => {
    const old = await ping();
    const recent = await ping();

    // The table pg-boss stores the ping queue's jobs in, as the queue our code created says.
    const { rows: queues } = await sql<{ table_name: string }>`
      select table_name from pgboss.queue where name = 'ping'`.execute(t.db);
    const table = sql.table(`pgboss.${queues[0]!.table_name}`);

    await waitFor(async () => {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from ${table}
        where id in (${old}::uuid, ${recent}::uuid) and state = 'completed'`.execute(t.db);
      return rows[0]!.n === 2 ? true : undefined;
    });

    await sql`update ${table} set completed_on = now() - interval '25 hours' where id = ${old}::uuid`.execute(
      t.db,
    );
    await sql`update ${table} set completed_on = now() - interval '23 hours' where id = ${recent}::uuid`.execute(
      t.db,
    );

    await worker.get<PgBossJobQueue>(JOB_QUEUE).supervise();

    const { rows } = await sql<{ id: string }>`
      select id::text from ${table} where id in (${old}::uuid, ${recent}::uuid)`.execute(t.db);
    expect(rows.map((r) => r.id)).toEqual([recent]);
  });
});
