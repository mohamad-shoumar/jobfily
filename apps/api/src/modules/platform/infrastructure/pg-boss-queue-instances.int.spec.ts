import type { INestApplicationContext } from '@nestjs/common';
import { hostname } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker } from '../../../bootstrap-worker.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { CheckWorkerHealth } from '../application/worker-health.js';
import { PgBossQueueInstances } from './pg-boss-queue-instances.js';

async function waitFor(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`not true after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

// pg-boss lists a worker's job loops from its first instance heartbeat, 30 s after it starts.
describe('the worker health check reads pg-boss instance registry', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let instances: PgBossQueueInstances;
  let worker: INestApplicationContext | undefined;

  beforeAll(async () => {
    t = await createTestDatabase();
    instances = new PgBossQueueInstances(t.url);
  });
  afterAll(async () => {
    await worker?.close();
    await instances?.close();
    await t?.destroy();
  });

  const check = () => new CheckWorkerHealth(instances, hostname()).execute();

  it('not healthy before a worker has started: on a new database pg-boss has made no registry yet', async () => {
    expect(await check()).toEqual({ healthy: false, reason: 'queue registry could not be read' });
  });

  it('healthy once the real worker runs its job loops, and not once it has stopped', async () => {
    worker = await createWorker({ DATABASE_URL: t.url, NODE_ENV: 'test' });
    await waitFor(async () => (await check()).healthy, 90_000);
    expect((await check()).reason).toMatch(/^worker live with \d+ job loops$/);

    await worker.close();
    worker = undefined;
    expect(await check()).toEqual({ healthy: false, reason: 'worker heartbeat stopped' });
  });
});
