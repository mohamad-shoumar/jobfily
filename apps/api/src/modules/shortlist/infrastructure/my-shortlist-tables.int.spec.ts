import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { USER_SCOPED_TABLES } from '../../../database/user-scope.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { ARRANGEMENTS, LEVELS, ROLES } from '../../catalog/domain/taxonomy.js';

// Values the typed schema would never allow go through an untyped handle on the same database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

async function expectRefused(attempt: Promise<unknown>, code: string, constraint?: string) {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e as { code?: string; constraint?: string },
  );
  expect(error, 'the database accepted it').not.toBeNull();
  expect(error!.code).toBe(code);
  if (constraint) expect(error!.constraint).toBe(constraint);
}

const CHECK = '23514';
const NOT_NULL = '23502';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const T0 = new Date('2026-12-03T10:00:00Z');
const TABLES = ['saved_filters', 'hidden_jobs'];

describe('saved filters and hidden jobs (migrations 0009 and 0013) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let jobId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
    const company = await db
      .insertInto('companies')
      .values({ name: 'Example' })
      .returning('id')
      .executeTakeFirstOrThrow();
    ({ id: jobId } = await db
      .insertInto('jobs')
      .values({
        company_id: company.id,
        title: 'Backend Engineer',
        role: 'backend',
        tagger_version: 'code-v1',
        dedup_key: 'example|backend engineer|',
      })
      .returning('id')
      .executeTakeFirstOrThrow());
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(db);
  });

  const columnsOf = async (table: string) =>
    (
      await sql<{ name: string }>`
        select column_name as name from information_schema.columns
        where table_schema = current_schema() and table_name = ${table}
        order by column_name`.execute(db)
    ).rows.map((r) => r.name);

  const insertUser = (email = 'ada@example.com') =>
    db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();

  const insertFilters = (userId: string, overrides: Row = {}) =>
    db
      .insertInto('saved_filters')
      .values({ user_id: userId, roles: ['backend'], created_at: T0, updated_at: T0, ...overrides })
      .execute();

  const hide = (userId: string, overrides: Row = {}) =>
    db
      .insertInto('hidden_jobs')
      .values({
        user_id: userId,
        job_id: jobId,
        created_at: T0,
        ...overrides,
      })
      .execute();

  it('both tables are per-user tables, guarded by userScoped (data rule 7)', () => {
    expect(USER_SCOPED_TABLES).toMatchObject({ saved_filters: 'user_id', hidden_jobs: 'user_id' });
  });

  describe('saved_filters', () => {
    it('holds one set per user, with empty lists, no remote and no date by default', async () => {
      const { id } = await insertUser();
      await insertFilters(id);
      const row = await db
        .selectFrom('saved_filters')
        .selectAll()
        .where('user_id', '=', id)
        .executeTakeFirstOrThrow();
      expect(row).toMatchObject({
        roles: ['backend'],
        levels: [],
        countries: [],
        remote: false,
        arrangements: [],
        skills: [],
        posted_within_days: null,
      });
      await expectRefused(insertFilters(id), UNIQUE, 'saved_filters_pkey');
    });

    it('refuses no role (data rule 8), a role, level or arrangement outside the lists, or a null in a list', async () => {
      const { id } = await insertUser();
      await expectRefused(insertFilters(id, { roles: [] }), CHECK, 'saved_filters_roles_check');
      await expectRefused(
        insertFilters(id, { roles: ['cook'] }),
        CHECK,
        'saved_filters_roles_check',
      );
      await expectRefused(
        insertFilters(id, { roles: sql`array['backend', null]::text[]` }),
        CHECK,
        'saved_filters_roles_check',
      );
      await expectRefused(
        insertFilters(id, { levels: ['principal'] }),
        CHECK,
        'saved_filters_levels_check',
      );
      await expectRefused(
        insertFilters(id, { arrangements: ['office'] }),
        CHECK,
        'saved_filters_arrangements_check',
      );
    });

    it('refuses a country that is not two capital letters, too many skills, or a date window outside 1-365', async () => {
      const { id } = await insertUser();
      await expectRefused(
        insertFilters(id, { countries: ['de'] }),
        CHECK,
        'saved_filters_countries_check',
      );
      await expectRefused(
        insertFilters(id, { countries: ['GBR'] }),
        CHECK,
        'saved_filters_countries_check',
      );
      await expectRefused(
        insertFilters(id, { skills: Array.from({ length: 51 }, (_, i) => `s${i}`) }),
        CHECK,
        'saved_filters_skills_check',
      );
      await expectRefused(
        insertFilters(id, { posted_within_days: 0 }),
        CHECK,
        'saved_filters_posted_within_days_check',
      );
      await expectRefused(
        insertFilters(id, { posted_within_days: 366 }),
        CHECK,
        'saved_filters_posted_within_days_check',
      );
      await expectRefused(
        insertFilters(id, { updated_at: new Date(T0.getTime() - 1) }),
        CHECK,
        'saved_filters_updated_at_check',
      );
      await expectRefused(insertFilters(id, { remote: null }), NOT_NULL);
    });
  });

  describe('hidden_jobs', () => {
    it('holds a job once per user, and two users can hide the same job', async () => {
      const a = await insertUser('ada@example.com');
      const b = await insertUser('grace@example.com');
      await hide(a.id);
      await hide(b.id);
      await expectRefused(hide(a.id), UNIQUE, 'hidden_jobs_pkey');
    });

    it('refuses a job that does not exist and a row with no time', async () => {
      const { id } = await insertUser();
      await expectRefused(hide(id, { job_id: '999999999' }), FOREIGN_KEY);
      await expectRefused(hide(id, { created_at: null }), NOT_NULL);
    });

    it('has no reason or note: a row is the user, the job and when it was hidden (migration 0013)', async () => {
      expect(await columnsOf('hidden_jobs')).toEqual(['created_at', 'job_id', 'user_id']);
      const { id } = await insertUser();
      await expect(hide(id, { reason: 'other' })).rejects.toThrow(/reason/);
    });
  });

  it('deleting a user deletes their saved filters and hidden jobs (data rule 1)', async () => {
    const a = await insertUser('ada@example.com');
    const b = await insertUser('grace@example.com');
    for (const { id } of [a, b]) {
      await insertFilters(id);
      await hide(id);
    }
    await db.deleteFrom('users').where('id', '=', a.id).execute();
    for (const table of TABLES) {
      const rows = await db.selectFrom(table).select('user_id').execute();
      expect(rows, table).toEqual([{ user_id: b.id }]);
    }
  });

  it('the CHECK lists equal the TypeScript constants', async () => {
    const values = async (table: string, constraint: string) => {
      const { rows } = await sql<{ def: string }>`
        select pg_get_constraintdef(c.oid) as def from pg_constraint c
        where c.conname = ${constraint} and c.conrelid = ${table}::regclass`.execute(db);
      expect(rows, `${table}.${constraint}`).toHaveLength(1);
      return [...rows[0]!.def.matchAll(/'([^']*)'/g)].map((m) => m[1]!).sort();
    };
    expect(await values('saved_filters', 'saved_filters_roles_check')).toEqual([...ROLES].sort());
    expect(await values('saved_filters', 'saved_filters_levels_check')).toEqual([...LEVELS].sort());
    expect(await values('saved_filters', 'saved_filters_arrangements_check')).toEqual(
      [...ARRANGEMENTS].sort(),
    );
  });

  it('migration 0013 goes down to 0012 and up again: a hidden job stays hidden both ways', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { id } = await insertUser();
    await hide(id);
    expect((await migrator.migrateTo('0012_authorize_rate_limit')).error).toBeUndefined();
    expect(await columnsOf('hidden_jobs')).toEqual([
      'created_at',
      'job_id',
      'note',
      'reason',
      'user_id',
    ]);
    expect(
      await db.selectFrom('hidden_jobs').select(['user_id', 'reason', 'note']).execute(),
    ).toEqual([{ user_id: id, reason: 'other', note: null }]);
    // 0009's rules are back: a reason from the list, required, and a note of 1-500 characters.
    await db.deleteFrom('hidden_jobs').execute();
    await expectRefused(hide(id, { reason: 'boring' }), CHECK, 'hidden_jobs_reason_check');
    await expectRefused(hide(id, { reason: 'other', note: '' }), CHECK, 'hidden_jobs_note_check');
    await expectRefused(hide(id), NOT_NULL);
    await hide(id, { reason: 'company', note: 'Agency' });

    await migrateToLatest(db);
    expect(await columnsOf('hidden_jobs')).toEqual(['created_at', 'job_id', 'user_id']);
    expect(await db.selectFrom('hidden_jobs').select('user_id').execute()).toEqual([
      { user_id: id },
    ]);
  });

  it('migration 0009 goes down to 0008 and up again', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0008_shortlist');
    expect(error).toBeUndefined();
    const exists = async (table: string) =>
      (
        await sql<{ exists: boolean }>`select to_regclass(${table}) is not null as exists`.execute(
          db,
        )
      ).rows[0]!.exists;
    for (const table of TABLES) expect(await exists(table), table).toBe(false);
    await migrateToLatest(db);
    for (const table of TABLES) expect(await exists(table), table).toBe(true);
  });
});
