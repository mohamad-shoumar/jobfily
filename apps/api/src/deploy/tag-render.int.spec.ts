import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type RenderStandIn,
  STAND_IN_KEY,
  startRenderStandIn,
} from '../testing/render-stand-in.js';
import { createTestDatabase, type TestDatabase } from '../testing/test-database.js';
import { TEMPORARY } from './render-database.js';

// The real command in its own process, against a real Postgres. Render's API is played by a local
// server. The catalog has no boards, so no job board and no model is ever called; a lock on the
// postings table holds the backfill in the middle of its work for the tests that interrupt it.

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OFFICE = { cidrBlock: '198.51.100.0/24', description: 'office' };

describe('tag-render: the database is open only while it tags', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let render: RenderStandIn;
  let blocker: pg.Client | null = null;
  const children: ChildProcess[] = [];

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => t?.destroy());
  beforeEach(async () => {
    render = await startRenderStandIn(t.url);
    render.allowList = [OFFICE];
  });
  afterEach(async () => {
    for (const child of children.splice(0)) child.kill('SIGKILL');
    await blocker?.end();
    blocker = null;
    await render.close();
  });

  const isOpen = () => render.allowList.some((e) => e.description === TEMPORARY);
  const until = async (what: string, test: () => boolean | Promise<boolean>) => {
    const deadline = Date.now() + 40_000;
    while (!(await test())) {
      if (Date.now() > deadline) throw new Error(`never happened: ${what}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  function start(args: string[], env: Record<string, string> = {}) {
    const child = spawn(
      process.execPath,
      [
        '--disable-warning=DEP0205',
        '--import',
        '@swc-node/register/esm-register',
        'src/deploy/tag-render.cli.ts',
        ...args,
      ],
      {
        cwd: apiDir,
        // A process group of its own, as a terminal gives a command.
        detached: true,
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'test',
          RENDER_API_KEY: STAND_IN_KEY,
          RENDER_API_URL: `${render.url}/v1`,
          PUBLIC_IP_URL: `${render.url}/ip`,
          CATALOG_AI_DAILY_USD: '0.5',
          ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    children.push(child);
    const run = { child, output: '', exit: null as Promise<number | null> | null };
    child.stdout.on('data', (d: Buffer) => (run.output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (run.output += d.toString()));
    run.exit = new Promise((resolve) => child.on('close', (code) => resolve(code)));
    return run as typeof run & { exit: Promise<number | null> };
  }

  /** Holds the backfill at its first query on postings, with the database open. */
  async function startAndHold(args: string[] = []) {
    blocker = new pg.Client({ connectionString: t.url });
    blocker.on('error', () => {});
    await blocker.connect();
    await blocker.query('begin; lock table postings in access exclusive mode');
    const run = start(args);
    await until('the backfill waits on postings', async () => {
      if (run.child.exitCode !== null) throw new Error(`ended early: ${run.output}`);
      return (await waitingBackends()).length === 1;
    });
    expect(isOpen()).toBe(true);
    return run;
  }
  const waitingBackends = async (): Promise<number[]> =>
    (
      await sql<{ pid: number }>`select pid from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'`.execute(t.db)
    ).rows.map((r) => r.pid);

  it('lets this computer in, runs the backfill with its options, and puts the allow list back', async () => {
    let wasOpen = false;
    render.onPatched = () => (wasOpen ||= isOpen());
    const run = start(['--days', '7', '--limit', '5']);
    expect(await run.exit).toBe(0);
    expect(wasOpen).toBe(true);
    expect(render.allowList).toEqual([OFFICE]);
    expect(run.output).toContain('done: no posting in this range is left to read');
    expect(run.output).toContain('closed');
  });

  it('never prints the API key, the password or the address of the database, nor puts them in an argument', async () => {
    const run = await startAndHold();
    const group = execFileSync('ps', ['-A', '-o', 'pgid=,args=']).toString().split('\n');
    const ours = group.filter((line) => line.trim().startsWith(`${run.child.pid} `));
    expect(ours.length).toBeGreaterThanOrEqual(2); // the command, and the backfill it started
    // The backfill's connection breaks: its error must not carry the address out either.
    await sql`select pg_terminate_backend(${(await waitingBackends())[0]})`.execute(t.db);
    expect(await run.exit).toBe(1);
    const { host, password } = new URL(t.url);
    for (const secret of [STAND_IN_KEY, t.url, host, `:${password}@`]) {
      expect(run.output).not.toContain(secret);
      expect(ours.join('\n')).not.toContain(secret);
    }
  });

  it('a backfill that crashes half way still closes the database', async () => {
    const run = await startAndHold();
    await sql`select pg_terminate_backend(${(await waitingBackends())[0]})`.execute(t.db);
    expect(await run.exit).toBe(1);
    expect(render.allowList).toEqual([OFFICE]);
  });

  it.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)(
    '%s lets the backfill finish its work, then closes the database',
    async (signal) => {
      const run = await startAndHold();
      // Ctrl-C reaches the whole group; a kill or a closed terminal may reach only the command.
      process.kill(signal === 'SIGINT' ? -run.child.pid! : run.child.pid!, signal);
      await until('the backfill heard it', () => run.output.includes('stopping'));
      expect(isOpen()).toBe(true);
      await blocker!.query('commit');
      expect(await run.exit).toBe(130);
      expect(run.output).toContain('stopped as asked');
      expect(render.allowList).toEqual([OFFICE]);
    },
  );

  it('killed outright it leaves the database open: the next run refuses, and `close` puts the list back', async () => {
    const run = await startAndHold();
    process.kill(-run.child.pid!, 'SIGKILL');
    await run.exit;
    expect(isOpen()).toBe(true);

    const next = start([]);
    expect(await next.exit).toBe(1);
    expect(next.output).toMatch(/already open.*tag-render close/s);

    const status = start(['status']);
    expect(await status.exit).toBe(0);
    expect(status.output).toContain('open');
    expect(isOpen()).toBe(true);

    const close = start(['close']);
    expect(await close.exit).toBe(0);
    expect(render.allowList).toEqual([OFFICE]);
  });

  it('when Render refuses to close, it says loudly that the database is open and how to close it', async () => {
    render.onPatched = () => {
      if (isOpen()) render.failPatches = [400];
    };
    const run = start([]);
    expect(await run.exit).toBe(1);
    expect(run.output).toMatch(/STILL OPEN.*tag-render close/s);
  });

  it('the terminal going away while it runs does not stop it from closing', async () => {
    const run = await startAndHold();
    run.child.stdout!.destroy();
    run.child.stderr!.destroy();
    process.kill(run.child.pid!, 'SIGHUP');
    await blocker!.query('commit');
    await until('the database is closed', () => !isOpen());
    expect(render.allowList).toEqual([OFFICE]);
  });

  it('reads the key from a file, and refuses a wrong command line before it touches Render', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'jobfily-key-')), 'key');
    writeFileSync(file, `${STAND_IN_KEY}\n`, { mode: 0o600 });
    const status = start(['status'], { RENDER_API_KEY: '', RENDER_API_KEY_FILE: file });
    expect(await status.exit).toBe(0);
    expect(render.requests.filter((r) => r.startsWith('PATCH'))).toEqual([]);

    render.requests.length = 0;
    expect(await start(['--nope']).exit).toBe(2);
    expect(await start([], { RENDER_API_KEY: '' }).exit).toBe(2);
    expect(await start([], { CATALOG_AI_DAILY_USD: '' }).exit).toBe(2);
    expect(render.requests).toEqual([]);
  });
});
