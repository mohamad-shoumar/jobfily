import type { INestApplicationContext } from '@nestjs/common';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker } from '../../../bootstrap-worker.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { NO_REPLY_CRON, NO_REPLY_QUEUE } from '../application/close-no-reply.js';

const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

// The real worker process (NestJS wiring, pg-boss, Postgres).
describe('the worker closes applications with no reply once a day', { timeout: 60_000 }, () => {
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

  it('is scheduled every day at 05:00 UTC', async () => {
    expect(NO_REPLY_CRON).toBe('0 5 * * *');
    const { rows } = await sql`
      select cron, timezone from pgboss.schedule where name = ${NO_REPLY_QUEUE}`.execute(t.db);
    expect(rows).toEqual([{ cron: '0 5 * * *', timezone: 'UTC' }]);
  });

  it('a run closes a card applied to 31 days ago', async () => {
    const [job] = await storeTuneJobs(t.db, [
      { id: CALDER, postedAt: daysAgo(40), firstSeen: daysAgo(40) },
    ]);
    const user = await t.db
      .insertInto('users')
      .values({ email: 'ada@example.com' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('applications')
      .values({
        user_id: user.id,
        job_id: job!.jobId,
        stage: 'applied',
        closed_reason: null,
        saved_at: daysAgo(32),
        applied_at: daysAgo(31),
        applied_how: 'extension',
        stage_changed_at: daysAgo(31),
      })
      .execute();

    await worker.get<JobQueue>(JOB_QUEUE).send(NO_REPLY_QUEUE, {});
    await expect
      .poll(() => t.db.selectFrom('applications').select(['stage', 'closed_reason']).execute(), {
        timeout: 30_000,
        interval: 200,
      })
      .toEqual([{ stage: 'closed', closed_reason: 'no_reply' }]);
  });
});
