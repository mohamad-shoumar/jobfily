import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { ARRANGEMENTS, ATS, LEVELS, ROLES } from '../domain/taxonomy.js';

// These tests insert values the typed schema would never allow ('opne', a short bit string),
// so they go through an untyped handle on the same real database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

// One real posting and one real non-developer posting from the 2026-11-28 fetch
// (greenhouse/10beauty), trimmed to what the tables keep.
const DESCRIPTION =
  "We are looking for a detail-oriented Associate Quality Test Engineer to join our team. In this role, you will help ensure the quality of our Pods, applicators, and machines, from incoming inspections and vendor sample reviews to design validation testing and final quality checks. You'll design and build the fixtures and tests that help us deliver a reliable product to our customers. This is an on-site role at our headquarters in Burlington, MA, with travel up to 30% of the time, both domestically and internationally.";
const ZERO_BITS = '0'.repeat(320);

interface PgError {
  code?: string;
  constraint?: string;
}

/** The statement must fail with this Postgres error code (and constraint, when one is named). */
async function expectRefused(
  attempt: Promise<unknown>,
  code: string,
  constraint?: string,
): Promise<void> {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e as PgError,
  );
  expect(error, 'the database accepted it').not.toBeNull();
  expect(error!.code).toBe(code);
  if (constraint) expect(error!.constraint).toBe(constraint);
}

/** The quoted values in a CHECK constraint, e.g. CHECK (role = ANY (ARRAY['backend'::text, ...])). */
async function checkValues(db: AnyDb, table: string, constraint: string): Promise<string[]> {
  const { rows } = await sql<{ def: string }>`
    select pg_get_constraintdef(c.oid) as def
    from pg_constraint c
    where c.conname = ${constraint} and c.conrelid = ${table}::regclass`.execute(db);
  expect(rows, `${table}.${constraint} exists`).toHaveLength(1);
  return [...rows[0]!.def.matchAll(/'([^']*)'/g)].map((m) => m[1]!).sort();
}

async function tableExists(db: AnyDb, table: string): Promise<boolean> {
  const { rows } = await sql<{
    exists: boolean;
  }>`select to_regclass(${table}) is not null as exists`.execute(db);
  return rows[0]!.exists;
}

const CATALOG_TABLES = [
  'companies',
  'boards',
  'postings',
  'jobs',
  'skills',
  'title_word_weights',
] as const;

describe('catalog tables (migration 0002) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let companyId: string;
  let boardId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as unknown as AnyDb;
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs, title_word_weights restart identity cascade`.execute(
      db,
    );
    // skills refuses delete and truncate (data rule 4), so only its owner can wipe it, on purpose:
    // here the guards are switched off for this one statement, inside a transaction.
    await db.transaction().execute(async (trx) => {
      await sql`alter table skills disable trigger user`.execute(trx);
      await sql`truncate skills`.execute(trx);
      await sql`alter table skills enable trigger user`.execute(trx);
    });
    ({ id: companyId } = await db
      .insertInto('companies')
      .values({ name: '10Beauty' })
      .returning('id')
      .executeTakeFirstOrThrow());
    ({ id: boardId } = await db
      .insertInto('boards')
      .values({ company_id: companyId, ats: 'greenhouse', slug: '10beauty', state: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow());
  });

  function job(overrides: Row = {}): Row {
    return {
      company_id: companyId,
      title: 'Associate Quality Test Engineer',
      role: 'qa_test',
      level: 'entry',
      years_min: null,
      arrangement: 'onsite',
      countries: ['US'],
      skill_bits: ZERO_BITS,
      skills: [],
      title_words: ['associate', 'quality', 'test', 'engineer'],
      excerpt: DESCRIPTION.slice(0, 280),
      description: DESCRIPTION,
      posted_at: new Date('2026-10-08T14:10:24Z'),
      status: 'open',
      evidence: JSON.stringify({
        arrangement: 'This is an on-site role at our headquarters in Burlington, MA',
      }),
      tagger_version: '1',
      dedup_key: '10beauty|associate quality test engineer|burlington massachusetts united states',
      ...overrides,
    };
  }
  const insertJob = (overrides: Row = {}) =>
    db.insertInto('jobs').values(job(overrides)).returning('id').executeTakeFirstOrThrow();

  function posting(overrides: Row = {}): Row {
    return {
      board_id: boardId,
      external_id: '5259160007',
      url: 'https://job-boards.greenhouse.io/10beauty/jobs/5259160007',
      content_hash: 'a3f1c2',
      verdict: 'developer',
      verdict_reason: 'Associate Quality Test Engineer',
      ...overrides,
    };
  }
  const insertPosting = (overrides: Row = {}) =>
    db.insertInto('postings').values(posting(overrides)).execute();

  describe('the CHECK lists equal the TypeScript vocabularies, so neither can drift', () => {
    it('jobs.role allows exactly ROLES', async () => {
      expect(await checkValues(db, 'jobs', 'jobs_role_check')).toEqual([...ROLES].sort());
    });
    it('jobs.level allows exactly LEVELS', async () => {
      expect(await checkValues(db, 'jobs', 'jobs_level_check')).toEqual([...LEVELS].sort());
    });
    it('jobs.arrangement allows exactly ARRANGEMENTS', async () => {
      expect(await checkValues(db, 'jobs', 'jobs_arrangement_check')).toEqual(
        [...ARRANGEMENTS].sort(),
      );
    });
    it('boards.ats allows exactly ATS', async () => {
      expect(await checkValues(db, 'boards', 'boards_ats_check')).toEqual([...ATS].sort());
    });
    it('every role in ROLES can be stored', async () => {
      for (const [i, role] of ROLES.entries()) await insertJob({ role, dedup_key: `role-${i}` });
      const { count } = await db
        .selectFrom('jobs')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow();
      expect(Number(count)).toBe(ROLES.length);
    });
  });

  describe('each CHECK refuses a wrong value', () => {
    it('a valid job is accepted (so the refusals below come from the one bad column)', async () => {
      await expect(insertJob()).resolves.toHaveProperty('id');
    });
    it("jobs.status 'opne' is refused", async () => {
      await expectRefused(insertJob({ status: 'opne' }), '23514', 'jobs_status_check');
    });
    it('a role not in the list is refused', async () => {
      await expectRefused(insertJob({ role: 'sales_engineer' }), '23514', 'jobs_role_check');
    });
    it("the string 'not_stated' is refused as a level: not stated is NULL", async () => {
      await expectRefused(insertJob({ level: 'not_stated' }), '23514', 'jobs_level_check');
    });
    it('a job with no role is refused: a non-developer posting is never a job', async () => {
      await expectRefused(insertJob({ role: null }), '23502');
    });
    it('level, arrangement, years and posted date may be NULL (not stated)', async () => {
      await expect(
        insertJob({ level: null, arrangement: null, years_min: null, posted_at: null }),
      ).resolves.toHaveProperty('id');
    });
    it('an arrangement not in the list is refused', async () => {
      await expectRefused(
        insertJob({ arrangement: 'remote-ish' }),
        '23514',
        'jobs_arrangement_check',
      );
    });
    it('negative years are refused', async () => {
      await expectRefused(insertJob({ years_min: -1 }), '23514', 'jobs_years_min_check');
    });
    it('an excerpt over 280 characters is refused', async () => {
      await expectRefused(
        insertJob({ excerpt: DESCRIPTION.slice(0, 281) }),
        '23514',
        'jobs_excerpt_length_check',
      );
    });
    it('evidence must be a JSON object (one entry per tag)', async () => {
      await expectRefused(
        insertJob({ evidence: '"on-site"' }),
        '23514',
        'jobs_evidence_object_check',
      );
    });
    it('a closed job that still holds its description is refused (retention rule)', async () => {
      await expectRefused(
        insertJob({ status: 'closed' }),
        '23514',
        'jobs_closed_has_no_text_check',
      );
      await expect(
        insertJob({ status: 'closed', description: null, excerpt: null }),
      ).resolves.toHaveProperty('id');
    });
    it('an ATS not in the list is refused', async () => {
      await expectRefused(
        db
          .insertInto('boards')
          .values({ company_id: companyId, ats: 'workday', slug: 'x' })
          .execute(),
        '23514',
        'boards_ats_check',
      );
    });
    it('a board state not in the list is refused, and a new board starts as candidate', async () => {
      await expectRefused(
        db
          .insertInto('boards')
          .values({ company_id: companyId, ats: 'lever', slug: '10beauty', state: 'alive' })
          .execute(),
        '23514',
        'boards_state_check',
      );
      const board = await db
        .insertInto('boards')
        .values({ company_id: companyId, ats: 'lever', slug: '10beauty' })
        .returning('state')
        .executeTakeFirstOrThrow();
      expect(board.state).toBe('candidate');
    });
    it('a posting verdict not in the list is refused', async () => {
      await expectRefused(insertPosting({ verdict: 'maybe' }), '23514', 'postings_verdict_check');
    });
    it('a posting verdict with no reason is refused', async () => {
      await expectRefused(insertPosting({ verdict_reason: null }), '23502');
    });
    it('a not-developer posting cannot point to a job', async () => {
      const { id: jobId } = await insertJob();
      await expectRefused(
        insertPosting({
          external_id: '5290017007',
          url: 'https://job-boards.greenhouse.io/10beauty/jobs/5290017007',
          verdict: 'not_developer',
          verdict_reason: 'Licensed Cosmetologist/Nail Tech (Big Sky, MT)',
          job_id: jobId,
        }),
        '23514',
        'postings_job_only_if_developer_check',
      );
    });
    it('every time column is timestamptz', async () => {
      const { rows } = await sql<{ table_name: string; column_name: string; data_type: string }>`
        select table_name, column_name, data_type from information_schema.columns
        where table_schema = 'public'
          and table_name in ('companies', 'boards', 'postings', 'jobs', 'skills', 'title_word_weights')
          and (column_name like '%\_at' or column_name like 'first\_seen%')`.execute(db);
      expect(rows.length).toBeGreaterThan(5);
      for (const row of rows)
        expect(`${row.table_name}.${row.column_name} ${row.data_type}`).toBe(
          `${row.table_name}.${row.column_name} timestamp with time zone`,
        );
    });
  });

  describe('keys', () => {
    it('the same (board, external id) twice is refused', async () => {
      await insertPosting();
      await expectRefused(
        insertPosting({ content_hash: 'b7e9d0' }),
        '23505',
        'postings_board_external_id_key',
      );
    });
    it('the same external id on another board is a different posting', async () => {
      await insertPosting();
      const { id: otherBoard } = await db
        .insertInto('boards')
        .values({ company_id: companyId, ats: 'ashby', slug: '10beauty' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await expect(insertPosting({ board_id: otherBoard })).resolves.toBeDefined();
    });
    it('the same (ats, slug) twice is refused', async () => {
      await expectRefused(
        db
          .insertInto('boards')
          .values({ company_id: companyId, ats: 'greenhouse', slug: '10beauty' })
          .execute(),
        '23505',
        'boards_ats_slug_key',
      );
    });
    it('two open jobs with one dedup_key are refused', async () => {
      await insertJob();
      await expectRefused(insertJob(), '23505', 'jobs_dedup_key_open_key');
    });
    it('a closed job and an open job may share a dedup_key (the opening came back)', async () => {
      await insertJob({ status: 'closed', description: null, excerpt: null });
      await expect(insertJob()).resolves.toHaveProperty('id');
    });
    it('reopening a closed job while another open one holds its key is refused', async () => {
      const closed = await insertJob({ status: 'closed', description: null, excerpt: null });
      await insertJob();
      await expectRefused(
        db
          .updateTable('jobs')
          .set({ status: 'open', description: DESCRIPTION })
          .where('id', '=', closed.id)
          .execute(),
        '23505',
        'jobs_dedup_key_open_key',
      );
    });
    it('deleting a board that has postings is refused (restrict): retire it as dead instead', async () => {
      await insertPosting();
      await expectRefused(
        db.deleteFrom('boards').where('id', '=', boardId).execute(),
        '23503',
        'postings_board_id_fkey',
      );
      expect(await db.selectFrom('postings').select('id').execute()).toHaveLength(1);
    });
    it('a posting pointing to a job that does not exist is refused', async () => {
      await expectRefused(insertPosting({ job_id: 999_999 }), '23503', 'postings_job_id_fkey');
    });
  });

  describe('skills and their fixed bit positions (data rule 4)', () => {
    it('skill_bits of the wrong length is refused', async () => {
      await expectRefused(insertJob({ skill_bits: '101' }), '22026');
      await expectRefused(insertJob({ skill_bits: '0'.repeat(321) }), '22026');
    });
    it('two skills on one bit are refused', async () => {
      await db.insertInto('skills').values({ name: 'python', bit: 0 }).execute();
      await expectRefused(
        db.insertInto('skills').values({ name: 'go', bit: 0 }).execute(),
        '23505',
        'skills_bit_key',
      );
    });
    it('a bit outside 0-319 is refused', async () => {
      await expectRefused(
        db.insertInto('skills').values({ name: 'python', bit: 320 }).execute(),
        '23514',
        'skills_bit_range_check',
      );
    });
    it("a skill's bit can never be changed", async () => {
      await db.insertInto('skills').values({ name: 'python', bit: 0 }).execute();
      await expectRefused(
        db.updateTable('skills').set({ bit: 1 }).where('name', '=', 'python').execute(),
        'P0001',
      );
    });
    it('a skill is never deleted, so its bit is never reused: it is retired', async () => {
      await db.insertInto('skills').values({ name: 'python', bit: 0 }).execute();
      await expectRefused(db.deleteFrom('skills').where('name', '=', 'python').execute(), 'P0001');
      await db
        .updateTable('skills')
        .set({ retired_at: new Date('2026-12-01T00:00:00Z') })
        .where('name', '=', 'python')
        .execute();
      await expectRefused(
        db.insertInto('skills').values({ name: 'go', bit: 0 }).execute(),
        '23505',
        'skills_bit_key',
      );
    });
    it('truncating skills is refused, alone, with cascade or with other tables, so a wipe never frees a bit', async () => {
      // Review finding 16: the delete guard is per row, and TRUNCATE skips row triggers.
      await db.insertInto('skills').values({ name: 'python', bit: 0 }).execute();
      await expectRefused(sql`truncate skills`.execute(db), 'P0001');
      await expectRefused(sql`truncate skills restart identity cascade`.execute(db), 'P0001');
      await expectRefused(sql`truncate title_word_weights, skills`.execute(db), 'P0001');
      const { rows } = await sql<{ name: string }>`select name from skills`.execute(db);
      expect(rows).toEqual([{ name: 'python' }]);
    });
    it('a negative title word weight is refused', async () => {
      await expectRefused(
        db.insertInto('title_word_weights').values({ word: 'engineer', weight: -0.5 }).execute(),
        '23514',
        'title_word_weights_weight_check',
      );
    });
  });

  it('the partial indexes on open jobs exist', async () => {
    const { rows } = await sql<{ indexname: string; indexdef: string }>`
      select indexname, indexdef from pg_indexes where tablename = 'jobs'`.execute(db);
    const byName = new Map(rows.map((r) => [r.indexname, r.indexdef]));
    for (const name of [
      'jobs_dedup_key_open_key',
      'jobs_role_level_open_idx',
      'jobs_countries_open_idx',
      'jobs_posted_at_open_idx',
    ])
      expect(byName.get(name), name).toMatch(/WHERE \(status = 'open'::text\)/);
    expect(byName.get('jobs_countries_open_idx')).toMatch(/USING gin/);
    expect(byName.get('jobs_company_id_idx')).toBeDefined();
  });
});

describe('migration 0002 goes down cleanly', () => {
  let t: TestDatabase | undefined;
  afterAll(async () => t?.destroy());

  it('down to 0001 removes every catalog table and function, keeps app_meta, and goes up again', async () => {
    t = await createTestDatabase();
    const db = t.db as unknown as AnyDb;
    for (const table of CATALOG_TABLES) expect(await tableExists(db, table), table).toBe(true);

    // migrateTo, not one step down, so later migrations don't change what this test undoes.
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0001_app_meta');
    expect(error).toBeUndefined();

    for (const table of CATALOG_TABLES) expect(await tableExists(db, table), table).toBe(false);
    expect(await tableExists(db, 'app_meta')).toBe(true);
    const { rows } = await sql<{ proname: string }>`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'`.execute(db);
    expect(rows).toEqual([]);

    await migrateToLatest(db);
    for (const table of CATALOG_TABLES) expect(await tableExists(db, table), table).toBe(true);
  });
});
