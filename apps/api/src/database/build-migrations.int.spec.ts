import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../testing/test-database.js';

// Tests run from src/, so they can't see what the deployed build contains. This one builds the api
// and runs migrations from dist/ the way production will.
const apiRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('the built api', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase({ migrate: false });
    execFileSync('pnpm', ['build'], { cwd: apiRoot, stdio: 'pipe' });
  }, 180_000);
  afterAll(async () => t?.destroy());

  it('migrates a database from dist/, so a deploy carries its SQL files', async () => {
    execFileSync('node', ['dist/database/migrate.cli.js', 'up'], {
      cwd: apiRoot,
      env: { PATH: process.env.PATH, DATABASE_URL: t.url, NODE_ENV: 'test' },
      stdio: 'pipe',
    });
    const { rows } = await sql<{
      n: number;
    }>`select count(*)::int as n from kysely_migration`.execute(t.db);
    expect(rows[0]!.n).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
