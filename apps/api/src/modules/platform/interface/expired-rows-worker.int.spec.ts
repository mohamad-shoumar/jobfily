import { createHash } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker } from '../../../bootstrap-worker.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import type { JobQueue } from '../application/job-queue.js';
import { EXPIRED_ROWS_CRON, EXPIRED_ROWS_QUEUE } from '../application/delete-expired-rows.js';
import { JOB_QUEUE } from './job-queue.module.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// The real worker process (NestJS wiring, pg-boss, Postgres): the clean-up is one of its daily jobs.
describe('the worker deletes expired rows once a day', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let worker: INestApplicationContext;

  beforeAll(async () => {
    t = await createTestDatabase();
    worker = await createWorker({
      DATABASE_URL: t.url,
      NODE_ENV: 'test',
      QUEUE_POLLING_SECONDS: '1',
    });
  });
  afterAll(async () => {
    await worker?.close();
    await t?.destroy();
  });

  it('schedules the clean-up every day at 04:30 UTC', async () => {
    expect(EXPIRED_ROWS_CRON).toBe('30 4 * * *');
    const { rows } = await sql<{ cron: string; timezone: string }>`
      select cron, timezone from pgboss.schedule where name = ${EXPIRED_ROWS_QUEUE}`.execute(t.db);
    expect(rows).toEqual([{ cron: '30 4 * * *', timezone: 'UTC' }]);
  });

  it('a run deletes an email link that expired days ago and keeps a live one', async () => {
    const link = (selector: string, expiresAt: Date) =>
      t.db
        .insertInto('email_sign_in_tokens')
        .values({
          selector,
          verifier_hash: createHash('sha256').update(selector).digest(),
          email: 'grace@example.com',
          created_at: new Date(expiresAt.getTime() - 15 * 60_000),
          expires_at: expiresAt,
        })
        .execute();
    await link('expired-days-ago', new Date(Date.now() - 3 * 24 * 3600_000));
    await link('live', new Date(Date.now() + 10 * 60_000));

    await worker.get<JobQueue>(JOB_QUEUE).send(EXPIRED_ROWS_QUEUE, {});

    const left = await waitFor(async () => {
      const rows = await t.db.selectFrom('email_sign_in_tokens').select('selector').execute();
      return rows.length === 1 ? rows : undefined;
    });
    expect(left).toEqual([{ selector: 'live' }]);
  });
});
