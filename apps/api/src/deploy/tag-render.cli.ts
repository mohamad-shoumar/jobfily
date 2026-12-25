import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { parseBackfillArgs } from '../modules/catalog/interface/ai-backfill.args.js';
import { AlreadyOpenError, hideSecrets, RenderDatabase, TEMPORARY } from './render-database.js';

/**
 * Tags a catalog deployed on Render from this computer (docs/deploy-render.md):
 *
 *   pnpm tag-render [--days N] [--limit N] [--dry-run]   open the database to this computer's
 *                                                        address, run ai-backfill on it, close it
 *   pnpm tag-render status                               show the allow list; changes nothing
 *   pnpm tag-render close                                close it after a run that was killed
 *
 * Settings: RENDER_API_KEY, or RENDER_API_KEY_FILE (a file holding it); RENDER_DATABASE, its name or
 * ID in Render (jobfily-db unless set); and ai-backfill's own, CATALOG_AI_DAILY_USD first of all.
 *
 * The backfill is a process of its own, so this one is left to close the database however the
 * backfill ends. It gets the database's address in its environment, never as an argument, and its
 * output passes through here so that no error message prints that address.
 * Exit status: ai-backfill's, 1 when opening or closing failed, 130 when stopped by a signal, 2 for a
 * wrong command line or setting (nothing was touched).
 */
const USAGE = 'usage: tag-render [--days N] [--limit N] [--dry-run] | status | close';

/** How long the database may take to accept this computer once it is on the list. */
const OPENING_MS = 120_000;

function refuse(message: string): never {
  console.error(message);
  process.exit(2);
}

function apiKey(): string {
  const { RENDER_API_KEY, RENDER_API_KEY_FILE } = process.env;
  let key = RENDER_API_KEY ?? '';
  if (key === '' && RENDER_API_KEY_FILE) {
    try {
      key = readFileSync(RENDER_API_KEY_FILE, 'utf8');
    } catch {
      refuse('tag-render: cannot read the file RENDER_API_KEY_FILE names');
    }
  }
  if (key.trim() === '') refuse('tag-render: set RENDER_API_KEY, or RENDER_API_KEY_FILE');
  return key.trim();
}

async function publicIp(): Promise<string> {
  const response = await fetch(process.env.PUBLIC_IP_URL ?? 'https://checkip.amazonaws.com', {
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const ip = response?.ok ? (await response.text()).trim() : '';
  if (!isIPv4(ip)) throw new Error("could not find this computer's public IPv4 address");
  return ip;
}

/** Waits until the database lets this computer in. Its errors are reduced to a code: they name the host. */
async function waitForDatabase(databaseUrl: string): Promise<void> {
  const deadline = Date.now() + OPENING_MS;
  let reason = '';
  while (!stoppedBy) {
    if (Date.now() > deadline) {
      throw new Error(`the database did not let this computer in (${reason})`);
    }
    const client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 10_000,
    });
    client.on('error', () => {}); // an error after connecting; the backfill's own connection matters
    try {
      await client.connect();
      return;
    } catch (error) {
      reason = (error as { code?: string }).code ?? 'the connection was closed or timed out';
    } finally {
      await client.end().catch(() => {});
    }
    await sleep(2_000);
  }
}

/** Runs ai-backfill on the database and gives its exit status. */
async function backfill(databaseUrl: string, args: string[]): Promise<number> {
  const { RENDER_API_KEY: _, RENDER_API_KEY_FILE: __, ...env } = process.env;
  const cli = join(
    dirname(fileURLToPath(import.meta.url)),
    '../modules/catalog/interface/ai-backfill.cli.ts',
  );
  const child = spawn(process.execPath, [...process.execArgv, cli, ...args], {
    env: { ...env, DATABASE_URL: databaseUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  passOn = (signal) => child.kill(signal);
  const hide = hideSecrets(databaseUrl);
  const print = (from: Readable, to: (line: string) => void) =>
    createInterface({ input: from }).on('line', (line) => to(hide(line)));
  print(child.stdout, console.log);
  print(child.stderr, console.error);
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

const args = process.argv.slice(2);
const command = args[0] === 'status' || args[0] === 'close' ? args[0] : 'run';
if (command !== 'run' && args.length > 1) refuse(USAGE);
if (command === 'run') {
  let dryRun = false;
  try {
    ({ dryRun } = parseBackfillArgs(args));
  } catch {
    refuse(USAGE);
  }
  if (!dryRun && !process.env.CATALOG_AI_DAILY_USD) {
    refuse(
      'tag-render: set CATALOG_AI_DAILY_USD, the most one UTC day may cost (for example 0.50)',
    );
  }
}

// From here on nothing but SIGKILL ends this process before the database is closed again: a signal is
// passed to the backfill, which finishes the postings it is reading, and a closed terminal only
// loses the output.
let stoppedBy: NodeJS.Signals | null = null;
let passOn: (signal: NodeJS.Signals) => void = () => {};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    stoppedBy ??= signal;
    passOn(signal);
  });
}
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});

const api = {
  url: process.env.RENDER_API_URL ?? 'https://api.render.com/v1',
  key: apiKey(),
  sleep: (ms: number) => sleep(ms),
};

async function run(database: RenderDatabase): Promise<number> {
  const ip = await publicIp();
  let ours = true;
  try {
    console.log(`opening ${database.name} to this computer`);
    await database.letIn(ip);
    const url = await database.url();
    await waitForDatabase(url);
    if (stoppedBy) return 130;
    const status = await backfill(url, args);
    return stoppedBy ? 130 : status;
  } catch (error) {
    ours = !(error instanceof AlreadyOpenError);
    throw error;
  } finally {
    // Also when opening failed: Render may have stored the entry before the answer got lost.
    if (ours) await close(database);
  }
}

async function close(database: RenderDatabase): Promise<void> {
  try {
    const closed = await database.shutOut();
    console.log(closed ? `${database.name} is closed again` : `${database.name}: nothing to close`);
  } catch (error) {
    throw new Error(
      `${database.name} may be STILL OPEN to this computer: ${(error as Error).message}. ` +
        `Run \`pnpm tag-render close\`, or remove the entry "${TEMPORARY}" in Render: ` +
        'the database, Info, Networking',
      { cause: error },
    );
  }
}

async function showStatus(database: RenderDatabase): Promise<void> {
  const list = await database.allowList();
  const open = list.some((entry) => entry.description === TEMPORARY);
  console.log(
    [
      `${database.name} (${database.id}): ${list.length} addresses on the allow list`,
      ...list.map((entry) => `  ${entry.cidrBlock}  ${entry.description}`),
      open
        ? 'open for tagging: a run is going on, or one was killed (then: pnpm tag-render close)'
        : 'not open for tagging',
    ].join('\n'),
  );
}

try {
  const database = await RenderDatabase.find(api, process.env.RENDER_DATABASE || 'jobfily-db');
  if (command === 'status') await showStatus(database);
  else if (command === 'close') await close(database);
  else process.exitCode = await run(database);
} catch (error) {
  console.error(`tag-render: ${(error as Error).message}`);
  process.exitCode = 1;
}
