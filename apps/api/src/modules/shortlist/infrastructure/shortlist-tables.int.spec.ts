import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { tuneTitles } from '../../../testing/tune-catalog.js';
import { titleWords } from '../domain/title-words.js';

// Raw inserts the typed schema would refuse go through an untyped handle on the same database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;

async function newJob(db: AnyDb, companyId: string, title: string, key: string) {
  return db
    .insertInto('jobs')
    .values({
      company_id: companyId,
      title,
      role: 'backend',
      tagger_version: 'code-v1',
      dedup_key: key,
    })
    .returning(['id', 'title_words'])
    .executeTakeFirstOrThrow();
}

async function columnsOf(db: AnyDb, table: string) {
  const { rows } = await sql<{
    column_name: string;
    data_type: string;
    is_nullable: string;
    is_generated: string;
  }>`
    select column_name, data_type, is_nullable, is_generated
    from information_schema.columns where table_name = ${table}`.execute(db);
  return new Map(rows.map((r) => [r.column_name, r]));
}

describe('migration 0008: what the shortlist reads', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let companyId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
    ({ id: companyId } = await db
      .insertInto('companies')
      .values({ name: 'Tune' })
      .returning('id')
      .executeTakeFirstOrThrow());
  });
  afterAll(async () => t?.destroy());

  it('jobs.title_words is computed by the database from the title, equal to titleWords() on every real tune title', async () => {
    const titles = tuneTitles();
    expect(titles.length).toBeGreaterThan(300);
    for (const [i, title] of titles.entries()) {
      const row = await newJob(db, companyId, title, `tune|${i}`);
      expect(row.title_words, title).toEqual(titleWords(title));
    }
  });

  it('title_words follows a changed title', async () => {
    const { id } = await newJob(db, companyId, 'Backend Engineer', 'follow|1');
    const row = await db
      .updateTable('jobs')
      .set({ title: 'Full-Stack Engineer (React)' })
      .where('id', '=', id)
      .returning('title_words')
      .executeTakeFirstOrThrow();
    expect(row.title_words).toEqual(['fullstack', 'engineer', 'react']);
  });

  it('title_words cannot be written by hand', async () => {
    const attempt = db
      .insertInto('jobs')
      .values({
        company_id: companyId,
        title: 'Backend Engineer',
        role: 'backend',
        title_words: ['made', 'up'],
        tagger_version: 'code-v1',
        dedup_key: 'by-hand|1',
      })
      .execute();
    await expect(attempt).rejects.toMatchObject({ code: '428C9' });
  });

  it("postings.posted_at keeps the board's own date, and may be left out", async () => {
    const column = (await columnsOf(db, 'postings')).get('posted_at');
    expect(column).toMatchObject({ data_type: 'timestamp with time zone', is_nullable: 'YES' });
  });

  it('down to 0006 gives back a plain title_words column and drops posted_at; up again computes them', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0006_posting_prints');
    expect(error).toBeUndefined();
    const down = await columnsOf(db, 'jobs');
    expect(down.get('title_words')).toMatchObject({ is_generated: 'NEVER', is_nullable: 'NO' });
    expect((await columnsOf(db, 'postings')).has('posted_at')).toBe(false);

    await migrateToLatest(db);
    expect((await columnsOf(db, 'jobs')).get('title_words')).toMatchObject({
      is_generated: 'ALWAYS',
    });
    const { title_words } = await db
      .selectFrom('jobs')
      .select('title_words')
      .where('dedup_key', '=', 'follow|1')
      .executeTakeFirstOrThrow();
    expect(title_words).toEqual(['fullstack', 'engineer', 'react']);
  });
});
