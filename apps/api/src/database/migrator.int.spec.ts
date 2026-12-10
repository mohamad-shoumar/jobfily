import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../testing/test-database.js';
import { createDatabase } from './database.js';
import { MIGRATIONS_DIR, MigrationFilesError, migrateDown, migrateToLatest } from './migrator.js';

async function tableExists(t: TestDatabase, table: string): Promise<boolean> {
  const { rows } = await sql<{
    exists: boolean;
  }>`select to_regclass(${table}) is not null as exists`.execute(t.db);
  return rows[0]!.exists;
}

async function migrationsDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'jobfily-migrations-'));
  for (const [name, body] of Object.entries(files)) await writeFile(join(dir, name), body);
  return dir;
}

describe('migrations', () => {
  let t: TestDatabase | undefined;
  afterEach(async () => t?.destroy());

  it('the real migrations go up and all the way down on Postgres 16', async () => {
    t = await createTestDatabase({ migrate: false });
    await migrateToLatest(t.db);
    expect(await tableExists(t, 'app_meta')).toBe(true);

    await migrateDown(t.db, { all: true });
    expect(await tableExists(t, 'app_meta')).toBe(false);
  });

  it('refuses a migration that has no down file, before running anything', async () => {
    t = await createTestDatabase({ migrate: false });
    const dir = await migrationsDir({ '0001_a.up.sql': 'create table a (id int);' });
    await expect(migrateToLatest(t.db, dir)).rejects.toThrow(MigrationFilesError);
    await expect(migrateToLatest(t.db, dir)).rejects.toThrow(/0001_a.*down/);
    expect(await tableExists(t, 'a')).toBe(false);
  });

  it('a migration that fails halfway leaves no half-changed schema', async () => {
    t = await createTestDatabase({ migrate: false });
    const dir = await migrationsDir({
      '0001_ok.up.sql': 'create table ok_table (id int);',
      '0001_ok.down.sql': 'drop table ok_table;',
      '0002_broken.up.sql': 'create table half_made (id int);\nselect * from no_such_table;',
      '0002_broken.down.sql': 'drop table half_made;',
    });
    await expect(migrateToLatest(t.db, dir)).rejects.toThrow(/no_such_table/);
    expect(await tableExists(t, 'half_made')).toBe(false);
    // The whole batch is one transaction, so the good migration before it is rolled back too
    // and the next deploy retries both from a known state.
    expect(await tableExists(t, 'ok_table')).toBe(false);
  });

  it('refuses two migrations with the same number', async () => {
    t = await createTestDatabase({ migrate: false });
    const dir = await migrationsDir({
      '0001_a.up.sql': 'select 1;',
      '0001_a.down.sql': 'select 1;',
      '0001_b.up.sql': 'select 1;',
      '0001_b.down.sql': 'select 1;',
    });
    await expect(migrateToLatest(t.db, dir)).rejects.toThrow(/0001/);
  });

  // A deploy may start two `migrate up` at once (a host that runs it before each service's deploy,
  // or a person running it by hand during one). Each is its own process with its own connection.
  async function twoMigrators(url: string, dir?: string): Promise<void> {
    const first = createDatabase(url, { max: 1, queryTimeoutMs: null });
    const second = createDatabase(url, { max: 1, queryTimeoutMs: null });
    try {
      await Promise.all([migrateToLatest(first, dir), migrateToLatest(second, dir)]);
    } finally {
      await Promise.all([first.destroy(), second.destroy()]);
    }
  }

  it('two migrate runs at once on a new database both succeed, and each migration is applied once', async () => {
    t = await createTestDatabase({ migrate: false });
    await twoMigrators(t.url);
    const shipped = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.up.sql')).length;
    const { rows } = await sql<{ name: string; n: number }>`
      select name, count(*)::int as n from kysely_migration group by name`.execute(t.db);
    expect(rows).toHaveLength(shipped);
    expect(rows.every((r) => r.n === 1)).toBe(true);
    expect(await tableExists(t, 'app_meta')).toBe(true);
  });

  it('a second migrate run waits for a slow first one instead of running its migrations again', async () => {
    t = await createTestDatabase({ migrate: false });
    // Run twice, the create table would fail the second time: the lock is what keeps both green.
    const dir = await migrationsDir({
      '0001_slow.up.sql': 'select pg_sleep(1);\ncreate table slow_table (id int);',
      '0001_slow.down.sql': 'drop table slow_table;',
    });
    await twoMigrators(t.url, dir);
    expect(await tableExists(t, 'slow_table')).toBe(true);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from kysely_migration where name = '0001_slow'`.execute(t.db);
    expect(rows[0]!.n).toBe(1);
  });
});
