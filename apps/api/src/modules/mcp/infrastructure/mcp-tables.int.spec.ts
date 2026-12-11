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
import { sha256 } from '../domain/hash.js';
import { MCP_SCOPES } from '../domain/scopes.js';
import { CLIENT_KINDS, LIMIT_SCOPES, REVOKE_REASONS, TOKEN_KINDS } from '../domain/vocabulary.js';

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
const T0 = new Date('2026-12-03T10:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const REGISTERED = 'jfm_0123456789abcdefghijkl';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const RESOURCE = 'https://jobs.example.com/api/mcp';
const TABLES = [
  'mcp_clients',
  'mcp_authorization_requests',
  'mcp_grants',
  'mcp_authorization_codes',
  'mcp_tokens',
  'mcp_rate_limits',
];

describe('the MCP authorization tables (migration 0010) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let n = 0;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users, mcp_clients, mcp_rate_limits cascade`.execute(db);
  });

  const insertUser = (email = `user${++n}@example.com`) =>
    db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();

  const client = (over: Row = {}) =>
    db
      .insertInto('mcp_clients')
      .values({
        id: CLAUDE,
        kind: 'metadata_document',
        name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        created_at: T0,
        refresh_after: at(300),
        ...over,
      })
      .execute();

  const grant = (userId: string, over: Row = {}) =>
    db
      .insertInto('mcp_grants')
      .values({
        user_id: userId,
        client_id: CLAUDE,
        scopes: ['shortlist:read'],
        resource: RESOURCE,
        created_at: T0,
        ...over,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

  const token = (grantId: string, over: Row = {}) =>
    db
      .insertInto('mcp_tokens')
      .values({
        token_hash: sha256(`t${++n}`),
        grant_id: grantId,
        kind: 'access',
        created_at: T0,
        expires_at: at(3600),
        ...over,
      })
      .execute();

  const code = (userId: string, over: Row = {}) =>
    db
      .insertInto('mcp_authorization_codes')
      .values({
        code_hash: sha256(`c${++n}`),
        user_id: userId,
        client_id: CLAUDE,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_challenge: CHALLENGE,
        scopes: ['shortlist:read'],
        resource: RESOURCE,
        created_at: T0,
        expires_at: at(60),
        ...over,
      })
      .execute();

  const request = (over: Row = {}) =>
    db
      .insertInto('mcp_authorization_requests')
      .values({
        id_hash: sha256(`r${++n}`),
        client_id: CLAUDE,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_challenge: CHALLENGE,
        scopes: ['shortlist:read', 'shortlist:write'],
        resource: RESOURCE,
        created_at: T0,
        expires_at: at(600),
        ...over,
      })
      .execute();

  it('connections and codes are per-user tables, guarded by userScoped (data rule 7); tokens and requests hold no user', () => {
    expect(USER_SCOPED_TABLES).toMatchObject({
      mcp_grants: 'user_id',
      mcp_authorization_codes: 'user_id',
    });
    expect(USER_SCOPED_TABLES).not.toHaveProperty('mcp_tokens');
    expect(USER_SCOPED_TABLES).not.toHaveProperty('mcp_authorization_requests');
  });

  describe('mcp_clients', () => {
    it("a registered client's id is jfm_ and 22 characters; a metadata document's is its https URL, with a time to read it again", async () => {
      await client();
      await client({ id: REGISTERED, kind: 'registered', refresh_after: null });
      await expectRefused(
        client({ id: 'jfm_short', kind: 'registered', refresh_after: null }),
        CHECK,
        'mcp_clients_id_check',
      );
      await expectRefused(client({ id: 'http://claude.ai/x' }), CHECK, 'mcp_clients_id_check');
      await expectRefused(
        client({ id: `${CLAUDE}/2`, refresh_after: null }),
        CHECK,
        'mcp_clients_kind_id_check',
      );
      await expectRefused(
        client({ id: 'jfm_0123456789abcdefghijkm', kind: 'metadata_document' }),
        CHECK,
        'mcp_clients_kind_id_check',
      );
      await expectRefused(
        client({ id: `${CLAUDE}/3`, kind: 'robot' }),
        CHECK,
        'mcp_clients_kind_check',
      );
    });

    it('refuses no redirect URI, more than 10, a blank or long name, and a link that is not https', async () => {
      await expectRefused(client({ redirect_uris: [] }), CHECK, 'mcp_clients_redirect_uris_check');
      await expectRefused(
        client({ redirect_uris: Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`) }),
        CHECK,
        'mcp_clients_redirect_uris_check',
      );
      await expectRefused(client({ name: '' }), CHECK, 'mcp_clients_name_check');
      await expectRefused(client({ name: 'x'.repeat(101) }), CHECK, 'mcp_clients_name_check');
      await expectRefused(client({ uri: 'http://claude.ai' }), CHECK, 'mcp_clients_uri_check');
      await expectRefused(client({ redirect_uris: null }), NOT_NULL);
    });
  });

  describe('secrets are stored as SHA-256 hashes only', () => {
    it('a request id, a code, a token and a rate-limit key must be 32 bytes', async () => {
      await client();
      const { id: userId } = await insertUser();
      const { id: grantId } = await grant(userId);
      await expectRefused(
        request({ id_hash: Buffer.from('jfq_plain') }),
        CHECK,
        'mcp_authorization_requests_id_hash_check',
      );
      await expectRefused(
        code(userId, { code_hash: Buffer.alloc(31) }),
        CHECK,
        'mcp_authorization_codes_code_hash_check',
      );
      await expectRefused(
        token(grantId, { token_hash: Buffer.from('jfa_plain') }),
        CHECK,
        'mcp_tokens_token_hash_check',
      );
      await expectRefused(
        db
          .insertInto('mcp_rate_limits')
          .values({ scope: 'connection', key_hash: Buffer.alloc(4), window_start: T0, hits: 1 })
          .execute(),
        CHECK,
        'mcp_rate_limits_key_hash_check',
      );
    });
  });

  describe('lifetimes, scopes and PKCE', () => {
    it('a consent request lives 10 minutes at most, a code 10 minutes at most, an access token an hour, a refresh token 30 days', async () => {
      await client();
      const { id: userId } = await insertUser();
      const { id: grantId } = await grant(userId);
      await expectRefused(
        request({ expires_at: at(601) }),
        CHECK,
        'mcp_authorization_requests_expiry_check',
      );
      await expectRefused(
        code(userId, { expires_at: at(601) }),
        CHECK,
        'mcp_authorization_codes_expiry_check',
      );
      await expectRefused(
        token(grantId, { expires_at: at(3601) }),
        CHECK,
        'mcp_tokens_expiry_check',
      );
      await token(grantId, { kind: 'refresh', expires_at: at(30 * 24 * 3600) });
      await expectRefused(
        token(grantId, { kind: 'refresh', expires_at: at(30 * 24 * 3600 + 1) }),
        CHECK,
        'mcp_tokens_expiry_check',
      );
      await expectRefused(token(grantId, { expires_at: T0 }), CHECK, 'mcp_tokens_expiry_check');
    });

    it('only a refresh token is ever used; an access token is not', async () => {
      await client();
      const { id: userId } = await insertUser();
      const { id: grantId } = await grant(userId);
      await token(grantId, { kind: 'refresh', expires_at: at(3600), used_at: at(10) });
      await expectRefused(token(grantId, { used_at: at(10) }), CHECK, 'mcp_tokens_used_check');
    });

    it('scopes come from the list, at least one; a PKCE challenge has its shape', async () => {
      await client();
      const { id: userId } = await insertUser();
      await expectRefused(grant(userId, { scopes: [] }), CHECK, 'mcp_grants_scopes_check');
      await expectRefused(grant(userId, { scopes: ['admin'] }), CHECK, 'mcp_grants_scopes_check');
      await expectRefused(
        code(userId, { scopes: ['openid'] }),
        CHECK,
        'mcp_authorization_codes_scopes_check',
      );
      await expectRefused(
        request({ code_challenge: 'plain' }),
        CHECK,
        'mcp_authorization_requests_code_challenge_check',
      );
      await expectRefused(
        code(userId, { code_challenge: 'x' }),
        CHECK,
        'mcp_authorization_codes_code_challenge_check',
      );
    });

    it('a revoked connection says when and why; a live one neither', async () => {
      await client();
      const { id: userId } = await insertUser();
      await grant(userId, { revoked_at: at(1), revoked_reason: 'user' });
      await expectRefused(grant(userId, { revoked_at: at(1) }), CHECK, 'mcp_grants_revoked_check');
      await expectRefused(
        grant(userId, { revoked_reason: 'user' }),
        CHECK,
        'mcp_grants_revoked_check',
      );
      await expectRefused(
        grant(userId, { revoked_at: at(1), revoked_reason: 'bored' }),
        CHECK,
        'mcp_grants_revoked_reason_check',
      );
    });
  });

  it("deleting a user deletes their codes, connections and every token of those connections, and no one else's (data rule 1)", async () => {
    await client();
    const a = await insertUser();
    const b = await insertUser();
    for (const { id } of [a, b]) {
      const { id: grantId } = await grant(id);
      await token(grantId);
      await token(grantId, { kind: 'refresh', expires_at: at(3600) });
      await code(id, { grant_id: grantId, used_at: at(1) });
    }
    await db.deleteFrom('users').where('id', '=', a.id).execute();
    const grants = await db.selectFrom('mcp_grants').select(['id', 'user_id']).execute();
    expect(grants.map((g) => g.user_id)).toEqual([b.id]);
    const tokens = await db.selectFrom('mcp_tokens').select('grant_id').execute();
    expect(tokens.map((t) => t.grant_id)).toEqual([grants[0]!.id, grants[0]!.id]);
    const codes = await db.selectFrom('mcp_authorization_codes').select('user_id').execute();
    expect(codes).toEqual([{ user_id: b.id }]);
  });

  it('the CHECK lists equal the TypeScript constants', async () => {
    const values = async (table: string, constraint: string) => {
      const { rows } = await sql<{ def: string }>`
        select pg_get_constraintdef(c.oid) as def from pg_constraint c
        where c.conname = ${constraint} and c.conrelid = ${table}::regclass`.execute(db);
      expect(rows, `${table}.${constraint}`).toHaveLength(1);
      return [...new Set([...rows[0]!.def.matchAll(/'([^']*)'/g)].map((m) => m[1]!))].sort();
    };
    expect(await values('mcp_clients', 'mcp_clients_kind_check')).toEqual([...CLIENT_KINDS].sort());
    expect(await values('mcp_grants', 'mcp_grants_revoked_reason_check')).toEqual(
      [...REVOKE_REASONS].sort(),
    );
    expect(await values('mcp_tokens', 'mcp_tokens_kind_check')).toEqual([...TOKEN_KINDS].sort());
    expect(await values('mcp_rate_limits', 'mcp_rate_limits_scope_check')).toEqual(
      [...LIMIT_SCOPES].sort(),
    );
    for (const [table, constraint] of [
      ['mcp_grants', 'mcp_grants_scopes_check'],
      ['mcp_authorization_codes', 'mcp_authorization_codes_scopes_check'],
      ['mcp_authorization_requests', 'mcp_authorization_requests_scopes_check'],
    ] as const)
      expect(await values(table, constraint)).toEqual([...MCP_SCOPES].sort());
  });

  it('migration 0010 goes down to 0009 and up again', async () => {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    const { error } = await migrator.migrateTo('0009_saved_filters_hidden_jobs');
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

  it('migration 0012 (the authorize limit scope) goes down to 0011 and up again; down drops only its rows', async () => {
    const window = new Date('2026-12-05T10:00:00Z');
    await db
      .insertInto('mcp_rate_limits')
      .values([
        { scope: 'authorize', key_hash: Buffer.alloc(32, 1), window_start: window, hits: 3 },
        { scope: 'registration', key_hash: Buffer.alloc(32, 2), window_start: window, hits: 1 },
      ])
      .execute();
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    expect((await migrator.migrateTo('0011_posting_place_ties')).error).toBeUndefined();
    const scopes = async () =>
      (
        await db
          .selectFrom('mcp_rate_limits')
          .select('scope')
          .where('window_start', '=', window)
          .execute()
      ).map((r) => r.scope);
    expect(await scopes()).toEqual(['registration']);
    await expectRefused(
      db
        .insertInto('mcp_rate_limits')
        .values({
          scope: 'authorize',
          key_hash: Buffer.alloc(32, 3),
          window_start: window,
          hits: 1,
        })
        .execute(),
      CHECK,
      'mcp_rate_limits_scope_check',
    );
    await migrateToLatest(db);
    await db
      .insertInto('mcp_rate_limits')
      .values({ scope: 'authorize', key_hash: Buffer.alloc(32, 3), window_start: window, hits: 1 })
      .execute();
    expect((await scopes()).sort()).toEqual(['authorize', 'registration']);
  });

  it('migration 0020 (more scopes) goes down to 0019 and up again: down takes the new scopes off a connection, and drops one left with none', async () => {
    await client();
    const { id: userId } = await insertUser();
    const { id: mixed } = await grant(userId, {
      scopes: ['shortlist:read', 'applications:write', 'profile:read'],
    });
    const { id: extension } = await grant(userId, {
      scopes: ['autofill'],
      resource: 'https://jobs.example.com/api/autofill',
    });
    await token(mixed);
    await token(extension);
    await code(userId, { scopes: ['autofill'] });
    await request({ scopes: ['shortlist:read', 'profile:write'] });
    await request({ scopes: ['shortlist:read'] });
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(MIGRATIONS_DIR) });
    expect((await migrator.migrateTo('0019_autofill')).error).toBeUndefined();
    const grants = await db.selectFrom('mcp_grants').select(['id', 'scopes']).execute();
    expect(grants).toEqual([{ id: mixed, scopes: ['shortlist:read'] }]);
    const tokens = await db.selectFrom('mcp_tokens').select('grant_id').execute();
    expect(tokens).toEqual([{ grant_id: mixed }]);
    expect(await db.selectFrom('mcp_authorization_codes').selectAll().execute()).toEqual([]);
    const requests = await db.selectFrom('mcp_authorization_requests').select('scopes').execute();
    expect(requests).toEqual([{ scopes: ['shortlist:read'] }]);
    await expectRefused(grant(userId, { scopes: ['autofill'] }), CHECK, 'mcp_grants_scopes_check');
    await migrateToLatest(db);
    await grant(userId, { scopes: ['autofill'] });
  });
});
