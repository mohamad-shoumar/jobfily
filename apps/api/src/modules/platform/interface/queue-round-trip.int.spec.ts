import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { HealthResponse } from '@jobfily/shared';
import { ModulesContainer } from '@nestjs/core';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PingWorker } from './ping.worker.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

const apiEnv = (url: string) => ({ DATABASE_URL: url, NODE_ENV: 'test', PING_ROUTE: 'on' });
const workerEnv = (url: string) => ({
  DATABASE_URL: url,
  NODE_ENV: 'test',
  QUEUE_POLLING_SECONDS: '1',
});

const health = async (api: INestApplication): Promise<HealthResponse> =>
  HealthResponse.parse((await request(api.getHttpServer()).get('/health').expect(200)).body);

const ping = async (api: INestApplication): Promise<string> =>
  (await request(api.getHttpServer()).post('/queue/ping').send({}).expect(202)).body.jobId;

/** Whether a process's Nest app has the ping queue handler among its providers. */
const runsPingHandler = (app: INestApplicationContext): boolean =>
  [...app.get(ModulesContainer).values()].some((module) => module.providers.has(PingWorker));

/** Waits until /health shows the answer to `jobId`. */
const answerTo = (api: INestApplication, jobId: string) =>
  waitFor(async () => {
    const rt = (await health(api)).queueRoundTrip;
    return rt?.jobId === jobId ? rt : undefined;
  });

// Each describe has its own database, api and worker, so neither depends on the other's run.
// pg-boss installs its schema on first use, which is slow on a busy machine.
describe('queue round trip: the api queues, the worker answers', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let api: INestApplication;
  let worker: INestApplicationContext | undefined;

  beforeAll(async () => {
    t = await createTestDatabase();
    api = await createApi(apiEnv(t.url));
    await api.init();
  });
  afterAll(async () => {
    await worker?.close();
    await api?.close();
    await t?.destroy();
  });

  it('a ping is answered by the worker process, not by the api that queued it', async () => {
    // The api process has no ping handler at all, so it cannot answer, however long it runs.
    expect(runsPingHandler(api)).toBe(false);

    const sentAt = Date.now();
    const jobId = await ping(api);
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    // Queued, not run inline: the job waits for a worker and /health has no answer yet.
    const { rows } = await sql<{ state: string }>`
      select state from pgboss.job where id = ${jobId}::uuid`.execute(t.db);
    expect(rows[0]?.state).toBe('created');
    expect((await health(api)).queueRoundTrip).toBeNull();

    worker = await createWorker(workerEnv(t.url));
    expect(runsPingHandler(worker)).toBe(true);

    const roundTrip = await answerTo(api, jobId);
    expect(roundTrip.answeredBy).toBe('worker');
    expect(Date.parse(roundTrip.answeredAt)).toBeGreaterThanOrEqual(sentAt - 1_000);
  });
});

describe('queue round trip: /health shows the newest answer', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let api: INestApplication;
  let worker: INestApplicationContext;

  beforeAll(async () => {
    t = await createTestDatabase();
    api = await createApi(apiEnv(t.url));
    await api.init();
    worker = await createWorker(workerEnv(t.url));
    expect(runsPingHandler(worker)).toBe(true);
  });
  afterAll(async () => {
    await worker?.close();
    await api?.close();
    await t?.destroy();
  });

  it('/health shows the latest ping, not the first one', async () => {
    const first = await ping(api);
    const firstAnswer = await answerTo(api, first);

    const second = await ping(api);
    const secondAnswer = await answerTo(api, second);

    expect(secondAnswer.jobId).not.toBe(first);
    expect(Date.parse(secondAnswer.answeredAt)).toBeGreaterThanOrEqual(
      Date.parse(firstAnswer.answeredAt),
    );
  });
});
