import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { createDatabase, type Database } from '../database/database.js';
import { migrateToLatest } from '../database/migrator.js';

export interface TestDatabase {
  url: string;
  db: Database;
  destroy(): Promise<void>;
}

/**
 * A fresh, empty Postgres database for one test file, on the shared container.
 * Each file gets its own database, so test files can run in parallel without seeing each other's rows.
 * `destroy()` drops it again, so a long run doesn't fill the container.
 */
export async function createTestDatabase(
  options: { migrate?: boolean } = {},
): Promise<TestDatabase> {
  const adminUrl = inject('postgresAdminUrl');
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = createDatabase(url.toString(), { max: 4 });
  if (options.migrate ?? true) await migrateToLatest(db);

  return {
    url: url.toString(),
    db,
    async destroy() {
      await db.destroy();
      // FORCE ends connections the test left open (a pg-boss pool, a worker), so the drop can't hang.
      const dropper = new pg.Client({ connectionString: adminUrl });
      await dropper.connect();
      try {
        await dropper.query(`drop database if exists ${name} with (force)`);
      } finally {
        await dropper.end();
      }
    },
  };
}
