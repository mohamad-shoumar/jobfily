import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../testing/test-database.js';
import { USER_SCOPED_TABLES, UserScopeError, userScoped } from './user-scope.js';

describe('the per-user table list (data rule 7) against the real schema', () => {
  let t: TestDatabase;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('lists every table with a user_id column, so a new per-user table is guarded once it is added', async () => {
    const { rows } = await sql<{ table: string }>`
      select c.table_name as table from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
      order by 1`.execute(t.db);
    const listed = Object.entries(USER_SCOPED_TABLES)
      .filter(([, column]) => column === 'user_id')
      .map(([table]) => table)
      .sort();
    expect(rows.map((r) => r.table)).toEqual(listed);
  });

  it('a guarded query runs on the real database, and an unguarded one never reaches it', async () => {
    const db = userScoped(t.db);
    const { id } = await t.db
      .insertInto('users')
      .values({ email: 'ada@example.com' })
      .returning('id')
      .executeTakeFirstOrThrow();
    expect(
      await db.selectFrom('users').select('email').where('id', '=', id).executeTakeFirst(),
    ).toEqual({ email: 'ada@example.com' });
    await expect(db.selectFrom('users').select('email').execute()).rejects.toThrow(UserScopeError);
  });
});
