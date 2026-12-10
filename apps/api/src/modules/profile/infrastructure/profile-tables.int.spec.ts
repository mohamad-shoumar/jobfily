import { FIELDS } from '@jobfily/shared';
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
import { PROFILE_FIELDS } from '../domain/fields.js';
import { applyChange } from '../domain/profile.js';
import { sha256Of } from '../domain/resume.js';
import { KyselyProfiles } from './kysely-profiles.js';
import { KyselyResumes } from './kysely-resumes.js';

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
const T1 = new Date('2026-12-04T10:00:00Z');
const TABLES = ['profiles', 'resumes'];
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

describe('profiles and resumes (migration 0014) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(db);
  });

  const insertUser = (email = 'sam@example.com') =>
    db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();

  const insertProfile = (userId: string, overrides: Row = {}) =>
    db
      .insertInto('profiles')
      .values({ user_id: userId, created_at: T0, updated_at: T0, ...overrides })
      .execute();

  const insertResume = (userId: string, overrides: Row = {}) =>
    db
      .insertInto('resumes')
      .values({
        user_id: userId,
        file_name: 'cv.pdf',
        size_bytes: PDF.length,
        sha256: sha256Of(PDF),
        content: PDF,
        uploaded_at: T0,
        ...overrides,
      })
      .execute();

  it('both tables are per-user tables, guarded by userScoped (data rule 7)', () => {
    expect(USER_SCOPED_TABLES).toMatchObject({ profiles: 'user_id', resumes: 'user_id' });
  });

  describe('profiles', () => {
    it('holds one row per user: no field, no answers and not onboarded by default', async () => {
      const { id } = await insertUser();
      await insertProfile(id);
      expect(
        await db
          .selectFrom('profiles')
          .select(['field', 'answers', 'onboarded_at'])
          .where('user_id', '=', id)
          .executeTakeFirstOrThrow(),
      ).toEqual({ field: null, answers: {}, onboarded_at: null });
      await expectRefused(insertProfile(id), UNIQUE, 'profiles_pkey');
    });

    it('refuses a field outside the list, answers that are not an object or too large, and bad dates', async () => {
      const { id } = await insertUser();
      await expectRefused(insertProfile(id, { field: 'cooking' }), CHECK, 'profiles_field_check');
      await expectRefused(insertProfile(id, { answers: '[]' }), CHECK, 'profiles_answers_check');
      await expectRefused(
        insertProfile(id, { answers: JSON.stringify({ notes: 'x'.repeat(40_000) }) }),
        CHECK,
        'profiles_answers_check',
      );
      await expectRefused(insertProfile(id, { answers: null }), NOT_NULL);
      await expectRefused(
        insertProfile(id, { updated_at: new Date(T0.getTime() - 1) }),
        CHECK,
        'profiles_updated_at_check',
      );
      await expectRefused(
        insertProfile(id, { onboarded_at: new Date(T0.getTime() - 1) }),
        CHECK,
        'profiles_onboarded_at_check',
      );
      await expectRefused(insertProfile('6f1c1d2e-0000-4000-8000-000000000001'), FOREIGN_KEY);
    });

    it('a request to be emailed when the field opens: none by default, only for a field with no jobs yet, never before the row', async () => {
      const { id } = await insertUser();
      await insertProfile(id, { field: 'finance' });
      const askedAt = async () =>
        (
          await db
            .selectFrom('profiles')
            .select('field_notify_at')
            .where('user_id', '=', id)
            .executeTakeFirstOrThrow()
        ).field_notify_at as Date | null;
      expect(await askedAt()).toBeNull();
      const ask = (overrides: Row) =>
        db.updateTable('profiles').set(overrides).where('user_id', '=', id).execute();
      await ask({ field_notify_at: T1 });
      expect(await askedAt()).toEqual(T1);
      await expectRefused(
        ask({ field_notify_at: new Date(T0.getTime() - 1) }),
        CHECK,
        'profiles_field_notify_at_check',
      );
      await expectRefused(ask({ field: 'software' }), CHECK, 'profiles_field_notify_field_check');
      await expectRefused(ask({ field: null }), CHECK, 'profiles_field_notify_field_check');
      await ask({ field: 'software', field_notify_at: null });
      expect(await askedAt()).toBeNull();
    });

    it('the field CHECK list equals FIELDS in packages/shared and PROFILE_FIELDS', async () => {
      const { rows } = await sql<{ def: string }>`
        select pg_get_constraintdef(c.oid) as def from pg_constraint c
        where c.conname = 'profiles_field_check' and c.conrelid = 'profiles'::regclass`.execute(db);
      expect(rows).toHaveLength(1);
      const listed = [...rows[0]!.def.matchAll(/'([^']*)'/g)].map((m) => m[1]!).sort();
      expect(listed).toEqual([...FIELDS].sort());
      expect(listed).toEqual([...PROFILE_FIELDS].sort());
    });
  });

  describe('resumes', () => {
    it('holds one CV per user', async () => {
      const { id } = await insertUser();
      await insertResume(id);
      await expectRefused(insertResume(id), UNIQUE, 'resumes_pkey');
    });

    it('refuses a name of 0 or over 200 characters, a size out of range or not the content, a hash not 32 bytes', async () => {
      const { id } = await insertUser();
      await expectRefused(insertResume(id, { file_name: '' }), CHECK, 'resumes_file_name_check');
      await expectRefused(
        insertResume(id, { file_name: `${'a'.repeat(197)}.pdf` }),
        CHECK,
        'resumes_file_name_check',
      );
      await expectRefused(
        insertResume(id, { size_bytes: 0, content: Buffer.alloc(0) }),
        CHECK,
        'resumes_size_bytes_check',
      );
      await expectRefused(
        insertResume(id, { size_bytes: 5_242_881, content: Buffer.alloc(5_242_881) }),
        CHECK,
        'resumes_size_bytes_check',
      );
      await expectRefused(
        insertResume(id, { size_bytes: PDF.length + 1 }),
        CHECK,
        'resumes_content_check',
      );
      await expectRefused(
        insertResume(id, { sha256: Buffer.alloc(31) }),
        CHECK,
        'resumes_sha256_check',
      );
      await expectRefused(insertResume(id, { content: null }), NOT_NULL);
      // 200 characters is fine, counted as characters, not bytes.
      await insertResume(id, { file_name: `${'é'.repeat(196)}.pdf` });
    });
  });

  describe('the repositories', () => {
    it('change() saves and reads back the request to be emailed', async () => {
      const { id } = await insertUser();
      const profiles = new KyselyProfiles(t.db);
      const saved = await profiles.change(id, T1, (current) =>
        applyChange(current, { field: 'healthcare', notifyWhenFieldOpens: true }, T1),
      );
      expect(saved.fieldNotifyAt).toEqual(T1);
      expect((await profiles.find(id))?.fieldNotifyAt).toEqual(T1);
    });

    it('change() makes the row the first time, and two changes at once keep both groups', async () => {
      const { id } = await insertUser();
      const profiles = new KyselyProfiles(t.db);
      await Promise.all(
        ['home', 'pay', 'notes', 'work'].map((group) =>
          profiles.change(id, T1, (current) =>
            applyChange(current, { answers: { [group]: group === 'notes' ? 'Hi' : {} } }, T1),
          ),
        ),
      );
      const saved = await profiles.find(id);
      expect(saved?.answers).toEqual({ home: {}, pay: {}, notes: 'Hi', work: {} });
      expect(saved?.createdAt).toEqual(T1);
    });

    it("a resume's details are read without its bytes, and the file with them", async () => {
      const { id } = await insertUser();
      const resumes = new KyselyResumes(t.db);
      expect(await resumes.info(id)).toBeNull();
      await resumes.save(id, {
        fileName: 'cv.pdf',
        sizeBytes: PDF.length,
        sha256: sha256Of(PDF),
        content: PDF,
        uploadedAt: T0,
      });
      expect(await resumes.info(id)).toEqual({
        fileName: 'cv.pdf',
        sizeBytes: PDF.length,
        uploadedAt: T0,
      });
      expect((await resumes.file(id))?.content).toEqual(PDF);
    });
  });

  it('deleting a user deletes their profile and CV (data rule 1)', async () => {
    const a = await insertUser('sam@example.com');
    const b = await insertUser('alex@example.com');
    for (const { id } of [a, b]) {
      await insertProfile(id);
      await insertResume(id);
    }
    await db.deleteFrom('users').where('id', '=', a.id).execute();
    for (const table of TABLES) {
      const rows = await db.selectFrom(table).select('user_id').execute();
      expect(rows, table).toEqual([{ user_id: b.id }]);
    }
  });

  it('migration 0014 goes down to 0013 and up again', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0013_hidden_jobs_no_reason');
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
  it('migration 0016 goes down to 0015, dropping the requests, and up again', async () => {
    const { id } = await insertUser();
    await insertProfile(id, { field: 'law', field_notify_at: T1 });
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    expect((await migrator.migrateTo('0015_profile_fields_of_work')).error).toBeUndefined();
    const hasColumn = async () =>
      (
        await sql<{ n: number }>`
          select count(*)::int as n from information_schema.columns
          where table_name = 'profiles' and column_name = 'field_notify_at'`.execute(db)
      ).rows[0]!.n === 1;
    expect(await hasColumn()).toBe(false);
    await migrateToLatest(db);
    expect(await hasColumn()).toBe(true);
    const row = await db
      .selectFrom('profiles')
      .select(['field', 'field_notify_at'])
      .where('user_id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ field: 'law', field_notify_at: null });
  });

  it('migration 0015 maps every old developer field to software; its down clears the new ones', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    expect((await migrator.migrateTo('0014_profiles')).error).toBeUndefined();
    const old = [
      'software',
      'ai_ml',
      'data',
      'infrastructure',
      'security',
      'quality',
      'customer_engineering',
      'management',
      null,
    ];
    const ids: string[] = [];
    for (const [i, field] of old.entries()) {
      const { id } = await insertUser(`old${i}@jobfily.example`);
      await insertProfile(id, { field });
      ids.push(id);
    }
    const fieldOf = async (id: string) =>
      (
        await db
          .selectFrom('profiles')
          .select('field')
          .where('user_id', '=', id)
          .executeTakeFirstOrThrow()
      ).field as string | null;

    await migrateToLatest(db);
    expect(await Promise.all(ids.map(fieldOf))).toEqual([
      ...old.slice(0, -1).map(() => 'software'),
      null,
    ]);
    await expectRefused(
      db.updateTable('profiles').set({ field: 'data' }).where('user_id', '=', ids[0]!).execute(),
      CHECK,
      'profiles_field_check',
    );

    const { id: finance } = await insertUser('finance@jobfily.example');
    await insertProfile(finance, { field: 'finance' });
    expect((await migrator.migrateTo('0014_profiles')).error).toBeUndefined();
    expect(await fieldOf(finance)).toBeNull();
    expect(await fieldOf(ids[0]!)).toBe('software');
    // The old list is back: an old field can be saved again.
    await db
      .updateTable('profiles')
      .set({ field: 'ai_ml' })
      .where('user_id', '=', finance)
      .execute();
    await migrateToLatest(db);
    expect(await fieldOf(finance)).toBe('software');
  });
});
