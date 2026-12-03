import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

// pg-boss installs its schema on the first ping, which is slow on a busy machine.
describe('POST /queue/ping is mounted only when PING_ROUTE is on', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication | undefined;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  afterAll(async () => {
    await t?.destroy();
  });

  const start = async (env: Record<string, string>) => {
    app = await createApi({ DATABASE_URL: t.url, ...env });
    await app.init();
    return app;
  };

  it('is not found when PING_ROUTE is not set, whatever NODE_ENV says', async () => {
    const api = await start({ NODE_ENV: 'test' });
    await request(api.getHttpServer()).post('/queue/ping').send({}).expect(404);
  });

  it('is not found when PING_ROUTE is off', async () => {
    const api = await start({ NODE_ENV: 'development', PING_ROUTE: 'off' });
    await request(api.getHttpServer()).post('/queue/ping').send({}).expect(404);
  });

  it('queues a ping when PING_ROUTE is on, whatever NODE_ENV says', async () => {
    // Not 'production': the api refuses to start there until a mail sender for sign-in links exists
    // (MAIL_SENDER, ADR 009). loadPlatformConfig never reads NODE_ENV.
    const api = await start({ NODE_ENV: 'development', PING_ROUTE: 'on' });
    const res = await request(api.getHttpServer()).post('/queue/ping').send({}).expect(202);
    expect(res.body.jobId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
