import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const EXAMPLE = join(apiDir, 'src/testing/boards-example.csv');

/** `pnpm boards-import`'s command, as package.json runs it, in its own process. */
function boards(args: string[], options: { url: string; input?: string; cwd?: string }) {
  const result = spawnSync(
    process.execPath,
    [
      '--disable-warning=DEP0205',
      '--import',
      '@swc-node/register/esm-register',
      'src/modules/catalog/interface/boards.cli.ts',
      ...args,
    ],
    {
      cwd: apiDir,
      env: {
        PATH: process.env.PATH,
        DATABASE_URL: options.url,
        NODE_ENV: 'test',
        ...(options.cwd ? { INIT_CWD: options.cwd } : {}),
      },
      input: options.input ?? '',
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('the boards import command (pnpm boards-import)', { timeout: 120_000 }, () => {
  let t: TestDatabase;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('loads a file and says what it did; run again, it adds nothing and still exits 0', async () => {
    const first = boards(['import', EXAMPLE], { url: t.url });
    expect(first.stderr).toBe('');
    expect(first.stdout.trim()).toBe(
      'boards import: 4 boards read, 4 added, 0 already there, 0 lines refused',
    );
    expect(first.status).toBe(0);

    const again = boards(['import', EXAMPLE], { url: t.url });
    expect(again.stdout.trim()).toBe(
      'boards import: 4 boards read, 0 added, 4 already there, 0 lines refused',
    );
    expect(again.status).toBe(0);
    const stored = await t.db.selectFrom('boards').select('state').execute();
    expect(stored.map((b) => b.state)).toEqual(['active', 'active', 'active', 'active']);
  });

  it('a relative path is read from the folder the command was typed in', () => {
    const dir = mkdtempSync(join(tmpdir(), 'boards-'));
    writeFileSync(join(dir, 'list.csv'), 'ats,slug,company\nlever,wingtip,Wingtip Toys\n');
    const result = boards(['import', 'list.csv'], { url: t.url, cwd: dir });
    expect(result.stdout).toContain('1 boards read, 1 added');
    expect(result.status).toBe(0);
  });

  it('import - reads standard input; refused lines go to stderr with their numbers, and the exit status is 1', () => {
    const result = boards(['import', '-'], {
      url: t.url,
      input: 'ats,slug,company\nlever,fourthcoffee,Fourth Coffee\nicims,x,X\n',
    });
    expect(result.stderr.trim()).toBe(
      'line 3: unknown ats "icims" (one of greenhouse, ashby, lever, workable)',
    );
    expect(result.stdout.trim()).toBe(
      'boards import: 1 boards read, 1 added, 0 already there, 1 lines refused',
    );
    expect(result.status).toBe(1);
  });

  it('nothing read exits 2: a wrong first line, a file that is not there, a wrong command line', () => {
    const header = boards(['import', '-'], { url: t.url, input: 'lever,x,X\n' });
    expect(header.stderr.trim()).toBe(
      'boards import: nothing loaded: the first line must be "ats,slug,company" or "ats,slug,company,region"',
    );
    expect(header.status).toBe(2);

    const missing = boards(['import', '/no/such/boards.csv'], { url: t.url });
    expect(missing.stderr.trim()).toBe('boards import: cannot read the file (ENOENT)');
    expect(missing.status).toBe(2);

    const usage = boards(['load', EXAMPLE], { url: t.url });
    expect(usage.stderr.trim()).toBe('usage: boards import <file.csv | ->');
    expect(usage.status).toBe(2);
  });
});
