import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { createTestDatabase } from './test-database.js';

async function databaseExists(name: string): Promise<boolean> {
  const admin = new pg.Client({ connectionString: inject('postgresAdminUrl') });
  await admin.connect();
  try {
    const { rows } = await admin.query('select 1 from pg_database where datname = $1', [name]);
    return rows.length === 1;
  } finally {
    await admin.end();
  }
}

describe('createTestDatabase', () => {
  it('drops its database on destroy, so a long run does not pile up databases on the container', async () => {
    const t = await createTestDatabase({ migrate: false });
    const name = new URL(t.url).pathname.slice(1);
    expect(await databaseExists(name)).toBe(true);

    await t.destroy();

    expect(await databaseExists(name)).toBe(false);
  });
});
