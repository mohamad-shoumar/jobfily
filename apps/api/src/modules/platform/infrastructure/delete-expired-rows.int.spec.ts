import { createHash } from 'node:crypto';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { DeleteExpiredRows } from '../application/delete-expired-rows.js';
import { KyselyExpiredRows } from './kysely-expired-rows.js';

// Rows go in through an untyped handle on the same database: the test writes every table, without
// loading the identity or MCP modules, which the worker never loads either.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;

const NOW = new Date('2026-12-06T04:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const later = (ms: number) => new Date(NOW.getTime() + ms);
let n = 0;
const hash = () => createHash('sha256').update(`row-${++n}`).digest();

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const RESOURCE = 'https://jobfily.example/api/mcp';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const OLD_DOCUMENT = 'https://old-tool.example/client.json';
const OLD_REGISTERED = 'jfm_oldunused0123456789ABC';
const NEW_REGISTERED = 'jfm_newunused0123456789ABC';
const OLD_CONNECTED = 'jfm_oldconnected0123456789';
const OLD_REVOKED_ONLY = 'jfm_oldrevokedonly01234567';

describe('the daily clean-up of expired rows (real Postgres)', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let user: string;
  const grants: Record<string, string> = {};

  const clean = (batchSize = 2) =>
    new DeleteExpiredRows(new KyselyExpiredRows(t.db), fixedClock(NOW), { batchSize }).execute();

  const ids = async (table: string, column: string) =>
    (await db.selectFrom(table).select(column).execute()).map((r) => r[column] as unknown);

  async function addGrant(name: string, clientId: string, over: Record<string, unknown> = {}) {
    const row = await db
      .insertInto('mcp_grants')
      .values({
        user_id: user,
        client_id: clientId,
        scopes: ['shortlist:read'],
        resource: RESOURCE,
        created_at: ago(40 * DAY),
        ...over,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    grants[name] = row.id as string;
  }

  const addToken = (grant: string, kind: 'access' | 'refresh', expiresAt: Date, used = false) => {
    const life = kind === 'access' ? HOUR : 30 * DAY;
    const createdAt = new Date(expiresAt.getTime() - life);
    return db
      .insertInto('mcp_tokens')
      .values({
        token_hash: hash(),
        grant_id: grants[grant],
        kind,
        created_at: createdAt,
        expires_at: expiresAt,
        used_at: used ? createdAt : null,
      })
      .execute();
  };

  const tokensOf = async (grant: string) =>
    (
      await db
        .selectFrom('mcp_tokens')
        .select('kind')
        .where('grant_id', '=', grants[grant])
        .execute()
    ).length;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
    user = (
      await db
        .insertInto('users')
        .values({ email: 'ada@example.com' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id as string;

    // Email links: three expired over a day ago, one expired an hour ago, one live.
    const link = (expiresAt: Date, selector: string) =>
      db
        .insertInto('email_sign_in_tokens')
        .values({
          selector,
          verifier_hash: hash(),
          email: 'ada@example.com',
          created_at: new Date(expiresAt.getTime() - 15 * MINUTE),
          expires_at: expiresAt,
        })
        .execute();
    await link(ago(3 * DAY), 'old-1');
    await link(ago(2 * DAY), 'old-2');
    await link(ago(DAY + MINUTE), 'old-3');
    await link(ago(HOUR), 'recent');
    await link(later(10 * MINUTE), 'live');

    const attempt = (expiresAt: Date, nonce: string) =>
      db
        .insertInto('google_sign_in_attempts')
        .values({
          state_hash: hash(),
          nonce,
          code_verifier: 'v'.repeat(43),
          created_at: new Date(expiresAt.getTime() - 10 * MINUTE),
          expires_at: expiresAt,
        })
        .execute();
    await attempt(ago(2 * DAY), 'old');
    await attempt(ago(HOUR), 'recent');
    await attempt(later(5 * MINUTE), 'live');

    // Sessions: idle-expired over a day ago, revoked over a day ago, at their cap over a day ago (go);
    // expired an hour ago, revoked an hour ago, live (stay).
    const session = (
      name: string,
      s: { created: Date; expires: Date; cap?: Date; revoked?: Date },
    ) =>
      db
        .insertInto('sessions')
        .values({
          user_id: user,
          token_hash: hash(),
          created_at: s.created,
          last_seen_at: s.created,
          expires_at: s.expires,
          absolute_expires_at: s.cap ?? new Date(s.created.getTime() + 30 * DAY),
          revoked_at: s.revoked ?? null,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
        .then((r) => [name, r.id as string] as const);
    const sessions = await Promise.all([
      session('idle-old', { created: ago(20 * DAY), expires: ago(6 * DAY) }),
      session('revoked-old', {
        created: ago(5 * DAY),
        expires: later(9 * DAY),
        revoked: ago(2 * DAY),
      }),
      session('capped-old', { created: ago(32 * DAY), expires: ago(2 * DAY), cap: ago(2 * DAY) }),
      session('idle-recent', { created: ago(15 * DAY), expires: ago(HOUR) }),
      session('revoked-recent', {
        created: ago(DAY),
        expires: later(13 * DAY),
        revoked: ago(HOUR),
      }),
      session('live', { created: ago(DAY), expires: later(13 * DAY) }),
    ]);
    Object.assign(grants, Object.fromEntries(sessions.map(([k, v]) => [`session:${k}`, v])));

    const window = (table: string, start: Date) =>
      db
        .insertInto(table)
        .values({
          scope: table === 'mcp_rate_limits' ? 'registration' : 'ip',
          key_hash: hash(),
          window_start: start,
          hits: 1,
        })
        .execute();
    for (const table of ['sign_in_rate_limits', 'mcp_rate_limits']) {
      await window(table, ago(2 * DAY));
      await window(table, ago(DAY + MINUTE));
      await window(table, ago(HOUR));
    }

    // Clients: Claude's document (connected), an old unused document, registered clients old and
    // unused, new and unused, old and connected, and old with only a long-revoked connection.
    const client = (id: string, over: Record<string, unknown>) =>
      db
        .insertInto('mcp_clients')
        .values({ id, redirect_uris: [CALLBACK], name: 'A tool', ...over })
        .execute();
    await client(CLAUDE, {
      kind: 'metadata_document',
      created_at: ago(60 * DAY),
      refresh_after: ago(3 * DAY),
    });
    await client(OLD_DOCUMENT, {
      kind: 'metadata_document',
      created_at: ago(5 * DAY),
      refresh_after: ago(2 * DAY),
    });
    await client(OLD_REGISTERED, { kind: 'registered', created_at: ago(31 * DAY) });
    await client(NEW_REGISTERED, { kind: 'registered', created_at: ago(29 * DAY) });
    await client(OLD_CONNECTED, { kind: 'registered', created_at: ago(60 * DAY) });
    await client(OLD_REVOKED_ONLY, { kind: 'registered', created_at: ago(60 * DAY) });

    const request = (expiresAt: Date) =>
      db
        .insertInto('mcp_authorization_requests')
        .values({
          id_hash: hash(),
          client_id: CLAUDE,
          redirect_uri: CALLBACK,
          code_challenge: CHALLENGE,
          scopes: ['shortlist:read'],
          resource: RESOURCE,
          created_at: new Date(expiresAt.getTime() - 10 * MINUTE),
          expires_at: expiresAt,
        })
        .execute();
    await request(ago(2 * DAY));
    await request(ago(HOUR));
    await request(later(5 * MINUTE));

    const code = (expiresAt: Date, used: boolean) =>
      db
        .insertInto('mcp_authorization_codes')
        .values({
          code_hash: hash(),
          user_id: user,
          client_id: CLAUDE,
          redirect_uri: CALLBACK,
          code_challenge: CHALLENGE,
          scopes: ['shortlist:read'],
          resource: RESOURCE,
          created_at: new Date(expiresAt.getTime() - MINUTE),
          expires_at: expiresAt,
          used_at: used ? new Date(expiresAt.getTime() - 30_000) : null,
        })
        .execute();
    await code(ago(2 * DAY), true);
    await code(ago(2 * DAY), false);
    await code(ago(HOUR), true);
    await code(later(30_000), false);

    // Connections. dead: every token expired over a day ago (a used refresh token among them).
    // rotating: old access tokens and a used refresh token expired, but its newest refresh token is
    // live, so every one of its tokens stays for reuse detection. lapsed: its last refresh token
    // expired an hour ago, within the margin. revokedOld: revoked 31 days ago. revokedRecent: revoked
    // 2 days ago, with a live refresh token. revokedOnly: the one connection of OLD_REVOKED_ONLY.
    await addGrant('dead', CLAUDE);
    await addToken('dead', 'access', ago(31 * DAY));
    await addToken('dead', 'refresh', ago(5 * DAY), true);
    await addToken('dead', 'refresh', ago(2 * DAY));
    await addGrant('rotating', CLAUDE);
    await addToken('rotating', 'access', ago(10 * DAY));
    await addToken('rotating', 'refresh', ago(3 * DAY), true);
    await addToken('rotating', 'refresh', later(20 * DAY));
    await addGrant('lapsed', OLD_CONNECTED);
    await addToken('lapsed', 'refresh', ago(HOUR));
    await addGrant('revokedOld', CLAUDE, { revoked_at: ago(31 * DAY), revoked_reason: 'user' });
    await addToken('revokedOld', 'refresh', later(DAY));
    await addGrant('revokedRecent', CLAUDE, {
      revoked_at: ago(2 * DAY),
      revoked_reason: 'refresh_reuse',
    });
    await addToken('revokedRecent', 'refresh', later(5 * DAY), true);
    await addGrant('revokedOnly', OLD_REVOKED_ONLY, {
      revoked_at: ago(35 * DAY),
      revoked_reason: 'logout_everywhere',
    });
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('deletes what expired over its margin ago, in small batches, and counts it per table', async () => {
    expect(await clean()).toEqual({
      email_sign_in_tokens: 3,
      google_sign_in_attempts: 1,
      sessions: 3,
      sign_in_rate_limits: 2,
      mcp_authorization_requests: 1,
      mcp_authorization_codes: 2,
      mcp_tokens: 3,
      mcp_grants: 2,
      mcp_rate_limits: 2,
      mcp_clients: 3,
    });
  });

  it('live rows, and rows that expired within the margin, stay', async () => {
    expect((await ids('email_sign_in_tokens', 'selector')).sort()).toEqual(['live', 'recent']);
    expect((await ids('google_sign_in_attempts', 'nonce')).sort()).toEqual(['live', 'recent']);
    expect((await ids('sessions', 'id')).sort()).toEqual(
      [
        grants['session:idle-recent'],
        grants['session:revoked-recent'],
        grants['session:live'],
      ].sort(),
    );
    expect(await ids('sign_in_rate_limits', 'window_start')).toEqual([ago(HOUR)]);
    expect(await ids('mcp_rate_limits', 'window_start')).toEqual([ago(HOUR)]);
    expect((await ids('mcp_authorization_requests', 'expires_at')).length).toBe(2);
    expect((await ids('mcp_authorization_codes', 'expires_at')).length).toBe(2);
  });

  it("a connection's tokens go only when its newest token expired over a day ago; until then a used one stays for reuse detection", async () => {
    expect(await tokensOf('dead')).toBe(0);
    expect(await tokensOf('rotating')).toBe(3);
    expect(await tokensOf('lapsed')).toBe(1);
    expect(await tokensOf('revokedRecent')).toBe(1);
  });

  it('a revoked connection goes 30 days after it was revoked, with its tokens; a live or recently revoked one stays', async () => {
    expect((await ids('mcp_grants', 'id')).sort()).toEqual(
      [grants.dead, grants.rotating, grants.lapsed, grants.revokedRecent].sort(),
    );
  });

  it('clients no connection holds go by the same rule as when a new one is added; one only a deleted revoked connection held goes too', async () => {
    expect((await ids('mcp_clients', 'id')).sort()).toEqual(
      [CLAUDE, NEW_REGISTERED, OLD_CONNECTED].sort(),
    );
  });

  it('a second run deletes nothing', async () => {
    const again = await clean();
    expect(Object.values(again).every((count) => count === 0)).toBe(true);
    expect(Object.keys(again)).toHaveLength(10);
  });

  it("the user's own rows that never expire are untouched", async () => {
    expect(await ids('users', 'email')).toEqual(['ada@example.com']);
  });
});
