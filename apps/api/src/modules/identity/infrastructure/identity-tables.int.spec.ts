import { type Kysely, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  SqlFileMigrationProvider,
  migrateToLatest,
} from '../../../database/migrator.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { RATE_LIMIT_SCOPES, SIGN_IN_PROVIDERS } from '../domain/providers.js';

// Values the typed schema would never allow go through an untyped handle on the same database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

interface PgError {
  code?: string;
  constraint?: string;
}

async function expectRefused(attempt: Promise<unknown>, code: string, constraint?: string) {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e as PgError,
  );
  expect(error, 'the database accepted it').not.toBeNull();
  expect(error!.code).toBe(code);
  if (constraint) expect(error!.constraint).toBe(constraint);
}

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';

const HASH = Buffer.alloc(32, 7);
const T0 = new Date('2026-12-03T10:00:00Z');
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
const days = (n: number) => minutes(n * 24 * 60);

const IDENTITY_TABLES = [
  'users',
  'user_identities',
  'sessions',
  'email_sign_in_tokens',
  'google_sign_in_attempts',
  'sign_in_rate_limits',
];

describe('identity tables (migration 0007) on real Postgres 16', () => {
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
    await sql`truncate users, email_sign_in_tokens, google_sign_in_attempts, sign_in_rate_limits cascade`.execute(
      db,
    );
  });

  const insertUser = (email = 'ada@example.com') =>
    db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();

  const insertSession = (userId: string, overrides: Row = {}) =>
    db
      .insertInto('sessions')
      .values({
        user_id: userId,
        token_hash: HASH,
        created_at: T0,
        last_seen_at: T0,
        expires_at: days(14),
        absolute_expires_at: days(30),
        ...overrides,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

  const insertEmailToken = (overrides: Row = {}) =>
    db
      .insertInto('email_sign_in_tokens')
      .values({
        selector: 'sel-1',
        verifier_hash: HASH,
        email: 'ada@example.com',
        created_at: T0,
        expires_at: minutes(15),
        ...overrides,
      })
      .execute();

  describe('users', () => {
    it('gets a random uuid id, not a counter that tells how many users there are', async () => {
      const a = await insertUser('ada@example.com');
      const b = await insertUser('grace@example.com');
      expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(b.id).not.toBe(a.id);
    });

    it('keeps one user per email', async () => {
      await insertUser('ada@example.com');
      await expectRefused(insertUser('ada@example.com'), UNIQUE, 'users_email_key');
    });

    it('refuses an email that is not trimmed and lower case, so one address is never two users', async () => {
      await expectRefused(insertUser('Ada@Example.com'), CHECK, 'users_email_check');
      await expectRefused(insertUser(' ada@example.com'), CHECK, 'users_email_check');
      await expectRefused(insertUser('no-at-sign'), CHECK, 'users_email_check');
    });
  });

  describe('user_identities', () => {
    it('keeps one user per provider and subject', async () => {
      const a = await insertUser('ada@example.com');
      const b = await insertUser('grace@example.com');
      await db
        .insertInto('user_identities')
        .values({ user_id: a.id, provider: 'google', subject: '1001' })
        .execute();
      await expectRefused(
        db
          .insertInto('user_identities')
          .values({ user_id: b.id, provider: 'google', subject: '1001' })
          .execute(),
        UNIQUE,
        'user_identities_provider_subject_key',
      );
    });

    it('refuses a provider that is not google or email', async () => {
      const a = await insertUser();
      await expectRefused(
        db
          .insertInto('user_identities')
          .values({ user_id: a.id, provider: 'github', subject: 'x' })
          .execute(),
        CHECK,
        'user_identities_provider_check',
      );
    });
  });

  describe('sessions', () => {
    it('refuses a token hash that is not a SHA-256 (32 bytes): a raw token is never stored', async () => {
      const a = await insertUser();
      await expectRefused(
        insertSession(a.id, { token_hash: Buffer.from('raw-token') }),
        CHECK,
        'sessions_token_hash_check',
      );
    });

    it('refuses a sliding expiry past the absolute cap', async () => {
      const a = await insertUser();
      await expectRefused(
        insertSession(a.id, { expires_at: days(31) }),
        CHECK,
        'sessions_expiry_check',
      );
    });

    it('refuses a session whose cap is more than 30 days after it was created', async () => {
      const a = await insertUser();
      await expectRefused(
        insertSession(a.id, { absolute_expires_at: days(31) }),
        CHECK,
        'sessions_expiry_check',
      );
    });

    it('needs a user', async () => {
      await expectRefused(
        db
          .insertInto('sessions')
          .values({
            token_hash: HASH,
            created_at: T0,
            last_seen_at: T0,
            expires_at: days(1),
            absolute_expires_at: days(1),
          })
          .execute(),
        NOT_NULL,
      );
    });
  });

  describe('email_sign_in_tokens', () => {
    it('accepts a link that lasts 15 minutes and refuses one that lasts longer', async () => {
      await insertEmailToken();
      await expectRefused(
        insertEmailToken({ selector: 'sel-2', expires_at: minutes(16) }),
        CHECK,
        'email_sign_in_tokens_expiry_check',
      );
    });

    it('refuses a verifier that is not a SHA-256: the secret half of a link is never stored', async () => {
      await expectRefused(
        insertEmailToken({ verifier_hash: Buffer.from('secret') }),
        CHECK,
        'email_sign_in_tokens_verifier_hash_check',
      );
    });

    it('refuses a use before the link was made', async () => {
      await expectRefused(
        insertEmailToken({ used_at: minutes(-1) }),
        CHECK,
        'email_sign_in_tokens_used_at_check',
      );
    });

    it('keeps each selector once', async () => {
      await insertEmailToken();
      await expectRefused(insertEmailToken(), UNIQUE, 'email_sign_in_tokens_selector_key');
    });
  });

  describe('google_sign_in_attempts', () => {
    it('refuses an attempt that lasts more than 10 minutes', async () => {
      await expectRefused(
        db
          .insertInto('google_sign_in_attempts')
          .values({
            state_hash: HASH,
            nonce: 'n',
            code_verifier: 'v',
            created_at: T0,
            expires_at: minutes(11),
          })
          .execute(),
        CHECK,
        'google_sign_in_attempts_expiry_check',
      );
    });
  });

  describe('sign_in_rate_limits', () => {
    it('refuses a scope that is not email or ip, and a count under 1', async () => {
      const row = { key_hash: HASH, window_start: T0, hits: 1 };
      await expectRefused(
        db
          .insertInto('sign_in_rate_limits')
          .values({ ...row, scope: 'user' })
          .execute(),
        CHECK,
        'sign_in_rate_limits_scope_check',
      );
      await expectRefused(
        db
          .insertInto('sign_in_rate_limits')
          .values({ ...row, scope: 'email', hits: 0 })
          .execute(),
        CHECK,
        'sign_in_rate_limits_hits_check',
      );
    });
  });

  it('deleting a user deletes its identities and sessions (data rule 1)', async () => {
    const a = await insertUser();
    await db
      .insertInto('user_identities')
      .values({ user_id: a.id, provider: 'email', subject: 'ada@example.com' })
      .execute();
    await insertSession(a.id);
    await db.deleteFrom('users').where('id', '=', a.id).execute();
    for (const table of ['user_identities', 'sessions']) {
      const { n } = await db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .executeTakeFirstOrThrow();
      expect(Number(n), table).toBe(0);
    }
  });

  it('every table with a user_id references users on delete cascade and has an index led by user_id (data rules 1, 6)', async () => {
    const { rows: tables } = await sql<{ table: string }>`
      select c.table_name as table from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
      order by 1`.execute(db);
    expect(tables.map((r) => r.table)).toEqual(
      expect.arrayContaining(['sessions', 'user_identities']),
    );

    for (const { table } of tables) {
      const { rows: fks } = await sql<{ target: string; on_delete: string }>`
        select confrelid::regclass::text as target, confdeltype as on_delete
        from pg_constraint
        where conrelid = ${table}::regclass and contype = 'f'
          and conkey = array[(select attnum from pg_attribute
                              where attrelid = ${table}::regclass and attname = 'user_id')]::smallint[]`.execute(
        db,
      );
      expect(fks, `${table}.user_id foreign key`).toEqual([{ target: 'users', on_delete: 'c' }]);

      const { rows: leading } = await sql<{ index: string }>`
        select i.indexrelid::regclass::text as index
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = ${table}::regclass and a.attname = 'user_id'`.execute(db);
      expect(leading.length, `${table}: an index led by user_id`).toBeGreaterThan(0);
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
    expect(await values('user_identities', 'user_identities_provider_check')).toEqual(
      [...SIGN_IN_PROVIDERS].sort(),
    );
    expect(await values('sign_in_rate_limits', 'sign_in_rate_limits_scope_check')).toEqual(
      [...RATE_LIMIT_SCOPES].sort(),
    );
  });

  it('migration 0007 goes down to 0006 and up again', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0006_posting_prints');
    expect(error).toBeUndefined();
    for (const table of IDENTITY_TABLES) {
      const { rows } = await sql<{ exists: boolean }>`
        select to_regclass(${table}) is not null as exists`.execute(db);
      expect(rows[0]!.exists, table).toBe(false);
    }
    await migrateToLatest(db);
    for (const table of IDENTITY_TABLES) {
      const { rows } = await sql<{ exists: boolean }>`
        select to_regclass(${table}) is not null as exists`.execute(db);
      expect(rows[0]!.exists, table).toBe(true);
    }
  });
});
