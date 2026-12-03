import {
  type BeforeApplicationShutdown,
  type INestApplication,
  Injectable,
  Module,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiModule } from '../../../api.module.js';
import { loadConfig } from '../../../config/config.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PING_QUEUE } from '../application/ping.js';
import type { PgBossJobQueue } from '../infrastructure/pg-boss-job-queue.js';
import { JOB_QUEUE } from './job-queue.module.js';
import { loadIdentityConfig } from '../../identity/interface/identity.config.js';
import { loadPlatformConfig } from './platform.config.js';

/** What a client saw from POST /queue/ping while the api was already shutting down. */
let baseUrl = '';
let statusDuringShutdown: number | undefined;

/**
 * Runs during shutdown before the HTTP server closes, when a deploy's last requests still arrive,
 * and sends one: a real request over the network to the real app.
 */
@Injectable()
class LateRequest implements BeforeApplicationShutdown {
  async beforeApplicationShutdown(): Promise<void> {
    const res = await fetch(`${baseUrl}/queue/ping`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    statusDuringShutdown = res.status;
  }
}

@Module({ providers: [LateRequest] })
class LateRequestModule {}

// pg-boss installs its schema on the first ping, which is slow on a busy machine.
describe('api shutdown order', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('a request arriving while the api shuts down is still served; the queue stops only once the HTTP server has stopped listening', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ApiModule.forRoot(
          loadConfig({ DATABASE_URL: t.url, NODE_ENV: 'test' }),
          loadPlatformConfig({ PING_ROUTE: 'on' }),
          loadIdentityConfig({ NODE_ENV: 'test' }),
        ),
        LateRequestModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    const first = await fetch(`${baseUrl}/queue/ping`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(first.status).toBe(202);

    // Watch the real queue's stop: is the server still taking requests when it runs?
    const queue = app.get<PgBossJobQueue>(JOB_QUEUE);
    const server = app.getHttpServer() as Server;
    let listeningWhenQueueStopped: boolean | undefined;
    const stop = queue.stop.bind(queue);
    queue.stop = async (options) => {
      listeningWhenQueueStopped = server.listening;
      return stop(options);
    };

    await app.close();

    expect(statusDuringShutdown).toBe(202);
    expect(listeningWhenQueueStopped).toBe(false);
    await expect(queue.send(PING_QUEUE, {})).rejects.toThrow('the job queue is stopped');
  });
});
