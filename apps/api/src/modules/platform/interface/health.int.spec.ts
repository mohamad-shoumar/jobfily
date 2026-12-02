import { createServer, type AddressInfo, type Socket } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import { type AppConfig, ConfigError } from '../../../config/config.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

describe('GET /health through the real NestJS app', () => {
  let t: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    t = await createTestDatabase();
    app = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test' });
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  it('reports the database as up when it answers', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up', queueRoundTrip: null });
  });

  it('sends basic security headers and no X-Powered-By, on a route and on a 404', async () => {
    for (const path of ['/health', '/no-such-route']) {
      const res = await request(app.getHttpServer()).get(path);
      expect(res.headers['x-powered-by'], path).toBeUndefined();
      expect(res.headers['x-content-type-options'], path).toBe('nosniff');
      expect(res.headers['x-frame-options'], path).toBe('DENY');
      expect(res.headers['referrer-policy'], path).toBe('no-referrer');
    }
  });

  it('still answers, with database down, when the database is unreachable', async () => {
    const down = await createApi({
      DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none',
      NODE_ENV: 'test',
    });
    await down.init();
    const res = await request(down.getHttpServer()).get('/health').expect(200);
    expect(res.body.database).toBe('down');
    await down.close();
  });

  it('still answers, with the round trip unknown, when reading the ping answers hangs on a lock', async () => {
    // A real hang: another session holds app_meta locked, so the read of the latest answer waits.
    const locker = new pg.Client({ connectionString: t.url });
    await locker.connect();
    try {
      await locker.query('begin');
      await locker.query('lock table app_meta in access exclusive mode');
      const res = await request(app.getHttpServer()).get('/health').timeout(5_000).expect(200);
      expect(res.body).toEqual({ status: 'ok', database: 'up', queueRoundTrip: null });
    } finally {
      await locker.query('rollback');
      await locker.end();
    }
  });
});

describe('GET /health when the database never answers', () => {
  it('answers within 5 s, with database down, when the database accepts the connection and then says nothing', async () => {
    // A black hole: the TCP connection opens, but no Postgres reply ever comes back.
    const sockets = new Set<Socket>();
    const blackHole = createServer((socket) => void sockets.add(socket));
    await new Promise<void>((resolve) => blackHole.listen(0, '127.0.0.1', resolve));
    const { port } = blackHole.address() as AddressInfo;
    const app = await createApi({
      DATABASE_URL: `postgres://nobody:x@127.0.0.1:${port}/none`,
      NODE_ENV: 'test',
    });
    try {
      await app.init();
      const res = await request(app.getHttpServer()).get('/health').timeout(5_000).expect(200);
      expect(res.body).toEqual({ status: 'ok', database: 'down', queueRoundTrip: null });
      expect(sockets.size).toBeGreaterThan(0);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => blackHole.close(resolve));
      await app.close();
    }
  });
});

describe('GET /health when reading the ping answers fails', () => {
  let t: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    t = await createTestDatabase();
    // The database answers, but the table the answers live in is gone: latest() throws.
    await t.db.schema.dropTable('app_meta').execute();
    app = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test' });
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  it('answers 200 with database up and the round trip unknown, not a 500', async () => {
    const res = await request(app.getHttpServer()).get('/health').timeout(5_000).expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up', queueRoundTrip: null });
  });
});

describe('start-up with a good environment', () => {
  it('the api keeps the config it was built with, so main.api listens on the checked PORT', async () => {
    const t = await createTestDatabase({ migrate: false });
    const app = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test', PORT: '4321' });
    try {
      expect(app.get<symbol, AppConfig>(APP_CONFIG).port).toBe(4321);
    } finally {
      await app.close();
      await t.destroy();
    }
  });
});

describe('start-up with a bad environment', () => {
  it('the api refuses to build without DATABASE_URL, naming it', async () => {
    await expect(createApi({ NODE_ENV: 'test' })).rejects.toThrow(ConfigError);
    await expect(createApi({ NODE_ENV: 'test' })).rejects.toThrow(/DATABASE_URL/);
  });

  it('the worker refuses too, from the same config check', async () => {
    await expect(createWorker({ NODE_ENV: 'test' })).rejects.toThrow(/DATABASE_URL/);
  });
});
