import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const webDir = join(root, 'apps/web');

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

interface Started {
  name: string;
  child: ChildProcess;
  log: string;
}

function start(
  name: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
  logDir: string,
): Started {
  const log = join(logDir, `${name}.log`);
  const out = createWriteStream(log);
  const child = spawn(process.execPath, args, {
    cwd,
    env: { PATH: process.env.PATH ?? '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(out);
  child.stderr?.pipe(out);
  return { name, child, log };
}

async function stop({ child }: Started): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  await exited;
  clearTimeout(timer);
}

async function waitForHttp(url: string, ok: (body: string) => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      const body = await res.text();
      if (res.ok && ok(body)) return;
      last = `${res.status} ${body.slice(0, 200)}`;
    } catch (error) {
      last = String(error);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${url} not ready after ${timeoutMs} ms (last: ${last})`);
}

/**
 * Starts the whole app for real: Postgres 16 (Testcontainers), migrations, the built api and worker,
 * and the built web app behind `vite preview`, whose /api proxy points at the api.
 * Build first: `pnpm test:e2e` at the root does.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  for (const built of [join(apiDir, 'dist/main.api.js'), join(webDir, 'dist/index.html')]) {
    if (!existsSync(built))
      throw new Error(`${built} is missing: run \`pnpm test:e2e\` at the root, which builds first`);
  }

  const logDir = mkdtempSync(join(tmpdir(), 'jobfily-e2e-'));
  console.log(`e2e: api, worker and web logs in ${logDir}`);
  const started: Started[] = [];
  let container: StartedPostgreSqlContainer | undefined;

  const teardown = async () => {
    // A process that died during the run explains a failed test: show the end of its log.
    for (const { name, child, log } of started) {
      if (child.exitCode !== null || child.signalCode !== null) {
        console.error(
          `--- ${name} exited early (${log}) ---\n${readFileSync(log, 'utf8').slice(-4000)}`,
        );
      }
    }
    await Promise.all(started.map(stop));
    await container?.stop();
  };

  try {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    const databaseUrl = container.getConnectionUri();

    const migrate = spawnSync(
      process.execPath,
      ['--import', '@swc-node/register/esm-register', 'src/database/migrate.cli.ts', 'up'],
      { cwd: apiDir, env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8' },
    );
    if (migrate.status !== 0)
      throw new Error(`migrations failed:\n${migrate.stdout}\n${migrate.stderr}`);

    // A small made-up catalog for the shortlist screen (apps/api/src/testing/synthetic-catalog.ts).
    const seed = spawnSync(
      process.execPath,
      [
        '--import',
        '@swc-node/register/esm-register',
        'src/testing/seed-catalog.cli.ts',
        '--jobs=400',
        '--closed=20',
        '--other-postings=200',
        '--description=600',
      ],
      { cwd: apiDir, env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8' },
    );
    if (seed.status !== 0) throw new Error(`seeding failed:\n${seed.stdout}\n${seed.stderr}`);

    const apiPort = await freePort();
    const webPort = await freePort();
    const webUrl = `http://127.0.0.1:${webPort}`;
    const env = {
      DATABASE_URL: databaseUrl,
      PORT: String(apiPort),
      NODE_ENV: 'test',
      // The web app's address: sign-in links point here, and the api checks Origin against it.
      PUBLIC_BASE_URL: webUrl,
      // The ping demo route is off unless asked for; the worker looks for jobs every second, not 30.
      PING_ROUTE: 'on',
      QUEUE_POLLING_SECONDS: '1',
      // The web server stands where the proxy does in production, so signIn can give each user an address.
      TRUST_PROXY_HOPS: '1',
    };
    const api = start('api', ['dist/main.api.js'], apiDir, env, logDir);
    started.push(api);
    // The sign-in test reads the email link from here (MAIL_SENDER=log outside production).
    process.env.E2E_API_LOG = api.log;
    started.push(start('worker', ['dist/main.worker.js'], apiDir, env, logDir));
    started.push(
      start(
        'web',
        [
          join(webDir, 'node_modules/vite/bin/vite.js'),
          'preview',
          '--host',
          '127.0.0.1',
          '--port',
          String(webPort),
          '--strictPort',
        ],
        webDir,
        { JOBFILY_API_URL: `http://127.0.0.1:${apiPort}` },
        logDir,
      ),
    );

    // Through the web server's proxy, so this also proves the page can reach the api.
    await waitForHttp(`${webUrl}/api/health`, (body) => body.includes('"status":"ok"'), 60_000);
    process.env.E2E_WEB_URL = webUrl;
    // Where a test writes what the browser extension would have reported (tests/autofill-stand-in.ts).
    process.env.E2E_DATABASE_URL = databaseUrl;
    return teardown;
  } catch (error) {
    for (const { name, log } of started) {
      console.error(
        `--- ${name} (${log}) ---\n${existsSync(log) ? readFileSync(log, 'utf8').slice(-4000) : ''}`,
      );
    }
    await teardown();
    throw error;
  }
}
