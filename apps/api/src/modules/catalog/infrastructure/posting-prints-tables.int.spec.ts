import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { MAX_NAMED_PLACES, MAX_PLACES } from '../domain/dedup/place-ties.js';
import { MAX_REQUISITION_IDS } from '../domain/dedup/requisition.js';
import { SKETCH_SIZE } from '../domain/dedup/text-sketch.js';

// These tests insert values the typed schema would never allow, so they go through an untyped
// handle on the same real database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

// MongoDB's two "Senior Solutions Architect" openings in Paris (greenhouse/mongodb, eval 5 tune
// pair-011): one title and one place, two jobs. Trimmed to what the tables keep.
const KEY = 'mongodb|senior solutions architect|paris';
const DESCRIPTION =
  'MongoDB is growing rapidly and seeking a Solutions Architect to be a key contributor to the overall internal and external success of the business.';

interface PgError {
  code?: string;
  constraint?: string;
  message?: string;
}

async function refusal(attempt: Promise<unknown>): Promise<PgError | null> {
  return attempt.then(
    () => null,
    (e: unknown) => e as PgError,
  );
}

async function expectRefused(attempt: Promise<unknown>, code: string, constraint: string) {
  const error = await refusal(attempt);
  expect(error, 'the database accepted it').not.toBeNull();
  expect([error!.code, error!.constraint]).toEqual([code, constraint]);
}

async function setUp(db: AnyDb) {
  const { id: companyId } = await db
    .insertInto('companies')
    .values({ name: 'MongoDB' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: boardId } = await db
    .insertInto('boards')
    .values({ company_id: companyId, ats: 'greenhouse', slug: 'mongodb', state: 'active' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const insertJob = (overrides: Row = {}) =>
    db
      .insertInto('jobs')
      .values({
        company_id: companyId,
        title: 'Senior Solutions Architect',
        role: 'solutions_fde',
        countries: ['FR'],
        excerpt: DESCRIPTION,
        description: DESCRIPTION,
        tagger_version: 'code-v1',
        dedup_key: KEY,
        ...overrides,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
  const insertPosting = (overrides: Row = {}) =>
    db
      .insertInto('postings')
      .values({
        board_id: boardId,
        external_id: '7292a',
        url: 'https://job-boards.greenhouse.io/mongodb/jobs/7292a',
        content_hash: 'v1:abc',
        verdict: 'developer',
        verdict_reason: 'solutions_fde: "Solutions Architect"',
        ...overrides,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
  return { insertJob, insertPosting };
}

describe("each posting's print and one key with two open jobs (migrations 0006, 0011) on real Postgres 16", () => {
  let t: TestDatabase;
  let db: AnyDb;
  let insertJob: Awaited<ReturnType<typeof setUp>>['insertJob'];
  let insertPosting: Awaited<ReturnType<typeof setUp>>['insertPosting'];

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as unknown as AnyDb;
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(db);
    ({ insertJob, insertPosting } = await setUp(db));
  });

  const print = (overrides: Row = {}): Row => ({
    dedup_key: KEY,
    text_sketch: [-5, 2, 9],
    requisitions: ['mongodb|4273634028'],
    places: ['paris'],
    named_places: ['paris'],
    ...overrides,
  });

  it('two open jobs may hold one dedup key: two openings with one title and place', async () => {
    await insertJob();
    await expect(insertJob()).resolves.toHaveProperty('id');
  });

  it("a posting's print is stored and read back as numbers and text", async () => {
    const { id } = await insertPosting(print());
    const row = await db
      .selectFrom('postings')
      .select(['dedup_key', 'text_sketch', 'requisitions', 'places', 'named_places'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual(print());
  });

  it('a posting with no print yet is allowed: it was attached before prints were kept', async () => {
    await expect(insertPosting()).resolves.toHaveProperty('id');
  });

  it('a print is whole or absent: a key, sketch, requisition or place list never stands alone', async () => {
    for (const missing of ['dedup_key', 'text_sketch', 'requisitions', 'places', 'named_places']) {
      await expectRefused(
        insertPosting(print({ [missing]: null })),
        '23514',
        'postings_print_whole_check',
      );
    }
  });

  it(`a sketch holds at most SKETCH_SIZE (${SKETCH_SIZE}) hashes, and a print at most MAX_REQUISITION_IDS (${MAX_REQUISITION_IDS}) requisitions`, async () => {
    const range = (n: number) => Array.from({ length: n }, (_, i) => i);
    await expect(insertPosting(print({ text_sketch: range(SKETCH_SIZE) }))).resolves.toBeDefined();
    await expectRefused(
      insertPosting(print({ external_id: 'b', text_sketch: range(SKETCH_SIZE + 1) })),
      '23514',
      'postings_text_sketch_size_check',
    );
    const ids = range(MAX_REQUISITION_IDS + 1).map((i) => `mongodb|${i}`);
    await expect(
      insertPosting(print({ external_id: 'c', requisitions: ids.slice(0, -1) })),
    ).resolves.toBeDefined();
    await expectRefused(
      insertPosting(print({ external_id: 'd', requisitions: ids })),
      '23514',
      'postings_requisitions_size_check',
    );
  });

  it(`a print holds at most MAX_PLACES (${MAX_PLACES}) places and MAX_NAMED_PLACES (${MAX_NAMED_PLACES}) named places`, async () => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `town ${i}`);
    await expect(
      insertPosting(print({ places: names(MAX_PLACES), named_places: names(MAX_NAMED_PLACES) })),
    ).resolves.toBeDefined();
    await expectRefused(
      insertPosting(print({ external_id: 'b', places: names(MAX_PLACES + 1) })),
      '23514',
      'postings_places_size_check',
    );
    await expectRefused(
      insertPosting(print({ external_id: 'c', named_places: names(MAX_NAMED_PLACES + 1) })),
      '23514',
      'postings_named_places_size_check',
    );
  });

  it('the indexes attach looks candidates up with cover open postings on a job only', async () => {
    const { rows } = await sql<{ indexname: string; indexdef: string }>`
      select indexname, indexdef from pg_indexes
      where tablename in ('postings', 'jobs')`.execute(db);
    const byName = new Map(rows.map((r) => [r.indexname, r.indexdef]));
    expect(byName.has('jobs_dedup_key_open_key')).toBe(false);
    // One company and title in any place: the dedup key without its place part (migration 0011).
    expect(byName.has('postings_dedup_key_open_idx')).toBe(false);
    expect(byName.get('postings_opening_title_open_idx')).toMatch(
      /split_part\(dedup_key, '\|'::text, 1\).*split_part\(dedup_key, '\|'::text, 2\).* WHERE \(\(closed_at IS NULL\) AND \(job_id IS NOT NULL\)\)/,
    );
    expect(byName.get('postings_requisitions_open_idx')).toMatch(
      /USING gin \(requisitions\) WHERE \(\(closed_at IS NULL\) AND \(job_id IS NOT NULL\)\)/,
    );
  });
});

describe('migration 0006 down and up', () => {
  let t: TestDatabase | undefined;
  afterAll(async () => t?.destroy());

  it('down is refused while one key holds two open jobs, naming the problem; once one closes, down brings the unique index back and drops the prints', async () => {
    t = await createTestDatabase();
    const db = t.db as unknown as AnyDb;
    const { insertJob } = await setUp(db);
    await insertJob();
    const second = await insertJob();
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });

    const refused = await migrator.migrateTo('0005_ai_tagging');
    expect(String(refused.error)).toContain('1 dedup key(s) have two or more open jobs');
    expect(await sql`select dedup_key from postings`.execute(db)).toBeDefined();

    await db
      .updateTable('jobs')
      .set({ status: 'closed', description: null, excerpt: null })
      .where('id', '=', second.id)
      .execute();
    const { error } = await migrator.migrateTo('0005_ai_tagging');
    expect(error).toBeUndefined();
    const columns = await sql<{ column_name: string }>`
      select column_name from information_schema.columns where table_name = 'postings'`.execute(db);
    expect(columns.rows.map((r) => r.column_name)).not.toContain('text_sketch');
    expect(await refusal(insertJob())).toMatchObject({
      code: '23505',
      constraint: 'jobs_dedup_key_open_key',
    });

    await migrateToLatest(db);
    await expect(insertJob()).resolves.toHaveProperty('id');
  });
});

describe('migration 0011 up and down', () => {
  let t: TestDatabase | undefined;
  afterAll(async () => t?.destroy());

  it('up clears every stored print, so each posting is judged again, and keeps its job; down clears them again and drops the place columns', async () => {
    t = await createTestDatabase();
    const db = t.db as unknown as AnyDb;
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    expect((await migrator.migrateTo('0010_mcp_oauth')).error).toBeUndefined();
    const { insertJob, insertPosting } = await setUp(db);
    const job = await insertJob();
    const { id } = await insertPosting({
      job_id: job.id,
      dedup_key: KEY,
      text_sketch: [-5, 2, 9],
      requisitions: [],
    });
    const printOf = () =>
      db.selectFrom('postings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

    await migrateToLatest(db);
    expect(await printOf()).toMatchObject({
      job_id: job.id,
      dedup_key: null,
      text_sketch: null,
      requisitions: null,
      places: null,
      named_places: null,
    });

    await db
      .updateTable('postings')
      .set({
        dedup_key: KEY,
        text_sketch: [1],
        requisitions: [],
        places: ['paris'],
        named_places: ['paris'],
      })
      .where('id', '=', id)
      .execute();
    expect((await migrator.migrateTo('0010_mcp_oauth')).error).toBeUndefined();
    const row = await printOf();
    expect(row).toMatchObject({
      job_id: job.id,
      dedup_key: null,
      text_sketch: null,
      requisitions: null,
    });
    expect(row).not.toHaveProperty('places');
    expect(row).not.toHaveProperty('named_places');
    // The 0006 print check is back as it was.
    await expectRefused(
      insertPosting({ external_id: 'b', dedup_key: KEY, text_sketch: [1], requisitions: null }),
      '23514',
      'postings_print_whole_check',
    );
    await expect(
      insertPosting({ external_id: 'c', dedup_key: KEY, text_sketch: [1], requisitions: [] }),
    ).resolves.toHaveProperty('id');
    await migrateToLatest(db);
  });
});
