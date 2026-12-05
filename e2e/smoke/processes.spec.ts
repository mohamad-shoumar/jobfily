import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { compose, composeOk, health, root, run, stack, until } from './stack.js';

const image = () => `jobfily-app:${stack().tag}`;

test.describe('the app image: migrate, api and worker', () => {
  test('migrate ran once on the new database, applied every migration the build ships, and exited 0', () => {
    const s = stack();
    const migrate = composeOk(s, [
      'ps',
      '--all',
      '--format',
      '{{.State}} {{.ExitCode}}',
      'migrate',
    ]);
    expect(migrate.trim()).toBe('exited 0');

    const shipped = readdirSync(join(root, 'apps/api/src/database/migrations')).filter((f) =>
      f.endsWith('.up.sql'),
    ).length;
    const applied = composeOk(s, [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'jobfily',
      '-d',
      'jobfily',
      '-tAc',
      'select count(*) from kysely_migration',
    ]);
    expect(shipped).toBeGreaterThan(0);
    expect(Number(applied.trim())).toBe(shipped);
  });

  test('the api and the worker containers are healthy by their own health checks', () => {
    const s = stack();
    expect(health(s, 'api')).toBe('healthy');
    expect(health(s, 'worker')).toBe('healthy');
    const said = composeOk(s, ['exec', '-T', 'worker', 'jobfily', 'worker-health']);
    expect(said.trim()).toMatch(/^worker live with \d+ job loops$/);
  });

  test('the worker answers a job the api queued, all through Caddy: POST /api/queue/ping, then /api/health shows its answer', async ({
    request,
  }) => {
    const { baseUrl } = stack();
    const sent = await request.post(`${baseUrl}/api/queue/ping`, { data: {} });
    expect(sent.status()).toBe(202);
    const { jobId } = (await sent.json()) as { jobId: string };
    const answer = await until(
      'the worker answering the ping',
      async () => {
        const body = await (await request.get(`${baseUrl}/api/health`)).json();
        return body.queueRoundTrip?.jobId === jobId ? body.queueRoundTrip : undefined;
      },
      20_000,
    );
    expect(answer.answeredBy).toBe('worker');
  });

  test("the worker never loaded the api's modules: it ran under a guard that refuses them, and the guard saw its imports", () => {
    const s = stack();
    const loaded = composeOk(s, [
      'exec',
      '-T',
      'worker',
      'cat',
      '/tmp/loaded-modules/main.worker.js.txt',
    ]).split('\n');
    expect(loaded.filter((line) => line.startsWith('REFUSED'))).toEqual([]);
    // The guard was really in place: it listed the worker's own modules and its queue package.
    expect(loaded.some((l) => l.endsWith('/dist/worker.module.js'))).toBe(true);
    expect(loaded.some((l) => l.includes('/dist/modules/catalog/'))).toBe(true);
    expect(loaded.some((l) => l.includes('/node_modules/pg-boss/'))).toBe(true);
    expect(loaded.some((l) => l.includes('/dist/modules/mcp/'))).toBe(false);
  });

  test('the same guard stops the api at once, so a worker that loaded api modules could not become healthy', () => {
    const result = run('docker', [
      'run',
      '--rm',
      '--read-only',
      '--tmpfs',
      '/tmp',
      '-v',
      `${join(root, 'e2e/smoke/api-modules-guard.mjs')}:/smoke/api-modules-guard.mjs:ro`,
      '-e',
      'NODE_OPTIONS=--import=/smoke/api-modules-guard.mjs',
      '-e',
      'NODE_ENV=test',
      '-e',
      'DATABASE_URL=postgres://nobody:nothing@127.0.0.1:1/none',
      image(),
      'api',
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('api-modules-guard: this process must not load');
  });

  test('in production the api refuses to start without a real mail sender, and says which variable', () => {
    const production = [
      '-e',
      'DATABASE_URL=postgres://nobody:nothing@127.0.0.1:1/none',
      '-e',
      'PUBLIC_BASE_URL=https://jobfily.example',
      '-e',
      'TRUST_PROXY_HOPS=1',
    ];
    // The image defaults to production; no MAIL_SENDER, then the development sender.
    for (const sender of [[], ['-e', 'MAIL_SENDER=log']]) {
      const result = run('docker', ['run', '--rm', ...production, ...sender, image(), 'api']);
      expect(result.status, sender.join(' ')).not.toBe(0);
      expect(result.stderr, sender.join(' ')).toContain(
        'Bad or missing environment variables: MAIL_SENDER',
      );
      expect(result.stderr).not.toContain('nothing@');
    }
    // Resend chosen, without its key and sender address: both are named, no value is printed.
    const resend = run('docker', [
      'run',
      '--rm',
      ...production,
      '-e',
      'MAIL_SENDER=resend',
      image(),
      'api',
    ]);
    expect(resend.status).not.toBe(0);
    expect(resend.stderr).toContain(
      'Bad or missing environment variables: MAIL_FROM, RESEND_API_KEY',
    );
  });

  test('boards import loads a board list piped into the app image (docker compose run --rm -T migrate boards import -), and adds nothing the second time', () => {
    const s = stack();
    const list = readFileSync(join(root, 'apps/api/src/testing/boards-example.csv'), 'utf8');
    const load = () =>
      compose(s, ['run', '--rm', '-T', 'migrate', 'boards', 'import', '-'], 120_000, list);
    const first = load();
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain(
      'boards import: 4 boards read, 4 added, 0 already there, 0 lines refused',
    );
    const again = load();
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain(
      'boards import: 4 boards read, 0 added, 4 already there, 0 lines refused',
    );
    const active = composeOk(s, [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'jobfily',
      '-d',
      'jobfily',
      '-tAc',
      "select count(*) from boards where state = 'active'",
    ]);
    expect(Number(active.trim())).toBe(4);
  });

  test('the image runs as an unprivileged user, holds no dev tools, and defaults to production', () => {
    const result = run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'sh',
      image(),
      '-c',
      'id -u; echo "$NODE_ENV"; ls /app/node_modules/.pnpm | grep -cE "^(vitest|typescript|@swc\\+core|@playwright\\+test|testcontainers|vite|@stryker-mutator\\+core)@" || true; command -v pnpm || echo no-pnpm; command -v claude || echo no-claude',
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual([
      '1000',
      'production',
      '0',
      'no-pnpm',
      'no-claude',
    ]);
  });
});
