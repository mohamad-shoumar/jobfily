import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { request } from '@playwright/test';
import { compose, composeOk, health, root, type Stack, until } from './stack.js';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      );
    });
  });
}

/**
 * Builds the two images from the repo's Dockerfile and starts deploy/compose.yml with the smoke
 * override: Postgres 16, migrate, api, worker and Caddy, plus a second Caddy in front of an echoing
 * stand-in. Every test then talks to the app through Caddy only. The project name is new on every
 * run, and nothing is kept on disk (no volumes), so `down` removes everything it started.
 * SMOKE_KEEP=1 leaves the stack running for a look afterwards.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const port = await freePort();
  const echoPort = await freePort();
  const s: Stack = {
    project: `jobfily-smoke-${randomBytes(3).toString('hex')}`,
    baseUrl: `https://localhost:${port}`,
    echoUrl: `https://localhost:${echoPort}`,
    tag: 'smoke',
    port,
    echoPort,
  };
  process.env.SMOKE_STACK = JSON.stringify(s);
  console.log(`smoke: project ${s.project}, app at ${s.baseUrl}`);

  const teardown = async () => {
    // Every container's log, kept with the test results (CI uploads them when a test fails).
    const results = join(root, 'e2e/test-results');
    mkdirSync(results, { recursive: true });
    writeFileSync(
      join(results, 'smoke-compose.log'),
      compose(s, ['logs', '--no-color', '--timestamps']).stdout,
    );
    if (process.env.SMOKE_KEEP === '1') {
      console.log(`smoke: left running; stop it with: docker compose -p ${s.project} down`);
      return;
    }
    compose(s, ['down', '--remove-orphans', '--timeout', '20'], 120_000);
  };

  try {
    composeOk(s, ['build'], 900_000);
    composeOk(s, ['up', '--detach'], 300_000);
    const ctx = await request.newContext({ ignoreHTTPSErrors: true });
    try {
      await until(
        'the api through Caddy',
        async () => {
          const res = await ctx.get(`${s.baseUrl}/api/health`).catch(() => undefined);
          return res?.ok() && (await res.json()).database === 'up' ? true : undefined;
        },
        120_000,
      );
    } finally {
      await ctx.dispose();
    }
    // The worker is listed with its job loops from its first heartbeat, 30 s after it starts.
    await until(
      'the worker container healthy',
      () => (health(s, 'worker') === 'healthy' ? true : undefined),
      150_000,
    );
    return teardown;
  } catch (error) {
    console.error(compose(s, ['ps', '--all']).stdout);
    console.error(compose(s, ['logs', '--no-color', '--tail', '80']).stdout);
    await teardown();
    throw error;
  }
}
