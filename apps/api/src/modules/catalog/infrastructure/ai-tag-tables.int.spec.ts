import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { TAG_PATHS } from '../domain/tagger/routing.js';
import { AI_FALLBACKS } from '../domain/tagger/stored-tags.js';
import { ARRANGEMENTS, LEVELS, NOT_DEVELOPER, ROLES } from '../domain/taxonomy.js';

// Values the typed schema would never allow go through an untyped handle on the same database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

interface PgError {
  code?: string;
  constraint?: string;
}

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

const CHECK = '23514';
const NOT_NULL = '23502';
const FOREIGN_KEY = '23503';

describe('posting_tags and catalog_ai_spend (migration 0005) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let postingId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as unknown as AnyDb;
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs, posting_tags, catalog_ai_spend restart identity cascade`.execute(
      db,
    );
    const { id: companyId } = await db
      .insertInto('companies')
      .values({ name: 'Metabase' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { id: boardId } = await db
      .insertInto('boards')
      .values({ company_id: companyId, ats: 'lever', slug: 'metabase', state: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow();
    ({ id: postingId } = await db
      .insertInto('postings')
      .values({
        board_id: boardId,
        external_id: '5eca795c-48dd-496a-be23-2181068a5450',
        url: 'https://jobs.lever.co/metabase/5eca795c-48dd-496a-be23-2181068a5450',
        content_hash: 'v1:abc',
        verdict: 'developer',
        verdict_reason: 'data: "Analytics Engineer"',
      })
      .returning('id')
      .executeTakeFirstOrThrow());
  });

  function tags(overrides: Row = {}): Row {
    return {
      posting_id: postingId,
      content_hash: 'v1:abc',
      role: 'data',
      level: null,
      years_min: null,
      arrangement: 'remote',
      countries: ['*'],
      skills: ['sql'],
      evidence: JSON.stringify({ role: 'Analytics Engineer', arrangement: 'Remote' }),
      tagger_version: 'code-v1',
      tagged_at: new Date('2026-12-03T02:00:00Z'),
      ...overrides,
    };
  }
  const insertTags = (overrides: Row = {}) =>
    db.insertInto('posting_tags').values(tags(overrides)).execute();

  function spend(overrides: Row = {}): Row {
    return {
      day: '2026-12-03',
      posting_id: postingId,
      reserved_usd: 0.005,
      reserved_at: new Date('2026-12-03T02:00:00Z'),
      ...overrides,
    };
  }
  const insertSpend = (overrides: Row = {}) =>
    db.insertInto('catalog_ai_spend').values(spend(overrides)).execute();

  describe('the CHECK lists equal the TypeScript vocabularies', () => {
    it('posting_tags.role allows exactly ROLES and not_developer', async () => {
      expect(await checkValues(db, 'posting_tags', 'posting_tags_role_check')).toEqual(
        [...ROLES, NOT_DEVELOPER].sort(),
      );
    });
    it('posting_tags.level allows exactly LEVELS', async () => {
      expect(await checkValues(db, 'posting_tags', 'posting_tags_level_check')).toEqual(
        [...LEVELS].sort(),
      );
    });
    it('posting_tags.arrangement allows exactly ARRANGEMENTS', async () => {
      expect(await checkValues(db, 'posting_tags', 'posting_tags_arrangement_check')).toEqual(
        [...ARRANGEMENTS].sort(),
      );
    });
    it('posting_tags.ai_path allows exactly TAG_PATHS', async () => {
      expect(await checkValues(db, 'posting_tags', 'posting_tags_ai_path_check')).toEqual(
        [...TAG_PATHS].sort(),
      );
    });
    it('posting_tags.ai_fallback allows exactly AI_FALLBACKS', async () => {
      expect(await checkValues(db, 'posting_tags', 'posting_tags_ai_fallback_check')).toEqual(
        [...AI_FALLBACKS].sort(),
      );
    });
  });

  describe('posting_tags refuses bad data (data rule 5)', () => {
    it('a valid row is accepted (so the refusals below come from the one bad column)', async () => {
      await insertTags();
    });
    it('a role not in the list is refused; not stated is NULL, never a string', async () => {
      await expectRefused(insertTags({ role: 'sales' }), CHECK, 'posting_tags_role_check');
      await expectRefused(insertTags({ role: 'not_stated' }), CHECK, 'posting_tags_role_check');
    });
    it('years outside 0-60 are refused', async () => {
      await expectRefused(insertTags({ years_min: -1 }), CHECK, 'posting_tags_years_min_check');
    });
    it('a fallback reason not in the list is refused', async () => {
      await expectRefused(
        insertTags({ ai_fallback: 'tired', ai_fallback_detail: 'x' }),
        CHECK,
        'posting_tags_ai_fallback_check',
      );
    });
    it('a fallback always says why, and a detail never stands without a fallback', async () => {
      await expectRefused(
        insertTags({ ai_fallback: 'model_error' }),
        CHECK,
        'posting_tags_fallback_detail_check',
      );
      await expectRefused(
        insertTags({ ai_fallback_detail: 'timed out' }),
        CHECK,
        'posting_tags_fallback_detail_check',
      );
    });
    it('evidence and the field sources must be JSON objects', async () => {
      await expectRefused(
        insertTags({ evidence: JSON.stringify(['Remote']) }),
        CHECK,
        'posting_tags_evidence_object_check',
      );
      await expectRefused(
        insertTags({ ai_sources: JSON.stringify(['model']) }),
        CHECK,
        'posting_tags_ai_sources_object_check',
      );
    });
    it('the content hash, version and time are required', async () => {
      for (const column of ['content_hash', 'tagger_version', 'tagged_at']) {
        await expectRefused(insertTags({ [column]: null }), NOT_NULL);
      }
    });
    it('one row per posting: a second row for the same posting is refused', async () => {
      await insertTags();
      await expectRefused(insertTags(), '23505', 'posting_tags_pkey');
    });
    it('a row for a posting that does not exist is refused', async () => {
      await expectRefused(insertTags({ posting_id: 999_999 }), FOREIGN_KEY);
    });
  });

  describe('catalog_ai_spend refuses bad data', () => {
    it('a reservation is accepted, and so is its settled cost', async () => {
      await insertSpend();
      await insertSpend({
        cost_usd: 0.0011,
        calls: 1,
        input_tokens: 4000,
        cached_input_tokens: 3000,
        output_tokens: 200,
        settled_at: new Date('2026-12-03T02:00:05Z'),
      });
    });
    it('a negative amount is refused', async () => {
      await expectRefused(insertSpend({ reserved_usd: -0.01 }), CHECK);
      await expectRefused(
        insertSpend({ cost_usd: -0.01, settled_at: new Date('2026-12-03T02:00:05Z') }),
        CHECK,
      );
    });
    it('a cost and its settled time come together', async () => {
      await expectRefused(
        insertSpend({ cost_usd: 0.001 }),
        CHECK,
        'catalog_ai_spend_settled_check',
      );
      await expectRefused(
        insertSpend({ settled_at: new Date('2026-12-03T02:00:05Z') }),
        CHECK,
        'catalog_ai_spend_settled_check',
      );
    });
    it('more cached tokens than input tokens is refused', async () => {
      await expectRefused(
        insertSpend({ input_tokens: 10, cached_input_tokens: 11 }),
        CHECK,
        'catalog_ai_spend_cached_tokens_check',
      );
    });
  });

  it('every time column is timestamptz, and the day is a date', async () => {
    const { rows } = await sql<{ table_name: string; column_name: string; data_type: string }>`
      select table_name, column_name, data_type from information_schema.columns
      where table_name in ('posting_tags', 'catalog_ai_spend')
        and (column_name like '%\_at' or column_name = 'day')`.execute(db);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const row of rows) {
      expect(row.data_type, `${row.table_name}.${row.column_name}`).toBe(
        row.column_name === 'day' ? 'date' : 'timestamp with time zone',
      );
    }
  });
});

describe('migration 0005 down and up', () => {
  let t: TestDatabase | undefined;
  afterAll(async () => t?.destroy());

  it('down to 0004 removes posting_tags and catalog_ai_spend and keeps the catalog; up adds them again', async () => {
    t = await createTestDatabase();
    const db = t.db as unknown as AnyDb;
    expect(await tableExists(db, 'posting_tags')).toBe(true);
    expect(await tableExists(db, 'catalog_ai_spend')).toBe(true);

    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0004_skills_never_truncated');
    expect(error).toBeUndefined();
    expect(await tableExists(db, 'posting_tags')).toBe(false);
    expect(await tableExists(db, 'catalog_ai_spend')).toBe(false);
    expect(await tableExists(db, 'postings')).toBe(true);

    await migrateToLatest(db);
    expect(await tableExists(db, 'posting_tags')).toBe(true);
    expect(await tableExists(db, 'catalog_ai_spend')).toBe(true);
  });
});
