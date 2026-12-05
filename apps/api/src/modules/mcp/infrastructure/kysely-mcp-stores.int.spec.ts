import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import type { NewTokens } from '../application/ports/authorization-store.js';
import { sha256 } from '../domain/hash.js';
import { KyselyAuthorizationStore } from './kysely-authorization-store.js';
import { KyselyConnections } from './kysely-connections.js';
import { KyselyMcpClients } from './kysely-mcp-clients.js';

const T0 = new Date('2026-12-03T10:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const RESOURCE = 'https://jobs.example.com/api/mcp';

describe('the MCP stores on real Postgres 16', () => {
  let t: TestDatabase;
  let clients: KyselyMcpClients;
  let store: KyselyAuthorizationStore;
  let connections: KyselyConnections;
  let n = 0;

  beforeAll(async () => {
    t = await createTestDatabase();
    clients = new KyselyMcpClients(t.db);
    store = new KyselyAuthorizationStore(t.db);
    connections = new KyselyConnections(t.db);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users, mcp_clients, mcp_rate_limits cascade`.execute(t.db);
    await clients.saveDocument(
      CLAUDE,
      { name: 'Claude', uri: 'https://claude.ai', redirectUris: [CALLBACK] },
      at(300),
      T0,
    );
  });

  const user = async () =>
    (
      await t.db
        .insertInto('users')
        .values({ email: `u${++n}@example.com` })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;

  const pair = (now = T0): NewTokens & { access: Buffer; refresh: Buffer } => {
    const access = sha256(`a${++n}`);
    const refresh = sha256(`r${++n}`);
    return {
      access,
      refresh,
      accessHash: access,
      accessExpiresAt: new Date(now.getTime() + 3600_000),
      refreshHash: refresh,
      refreshExpiresAt: new Date(now.getTime() + 30 * 86400_000),
      createdAt: now,
    };
  };

  async function newCode(userId: string, over: { expiresAt?: Date } = {}) {
    const hash = sha256(`code${++n}`);
    await store.saveCode(hash, {
      userId,
      clientId: CLAUDE,
      redirectUri: CALLBACK,
      codeChallenge: CHALLENGE,
      scopes: ['shortlist:read', 'shortlist:write'],
      resource: RESOURCE,
      createdAt: T0,
      expiresAt: over.expiresAt ?? at(60),
    });
    return hash;
  }

  /** A connection for the user, with its first tokens. */
  async function connect(userId: string) {
    const tokens = pair();
    const grantId = (await store.redeemCode(await newCode(userId), tokens, at(1)))!;
    return { grantId, ...tokens };
  }

  describe('clients', () => {
    it('keeps a metadata document as read, and the next read replaces it', async () => {
      expect(await clients.find(CLAUDE)).toEqual({
        id: CLAUDE,
        kind: 'metadata_document',
        name: 'Claude',
        uri: 'https://claude.ai',
        redirectUris: [CALLBACK],
        refreshAfter: at(300),
      });
      await clients.saveDocument(
        CLAUDE,
        { name: 'Claude 2', uri: null, redirectUris: [CALLBACK] },
        at(900),
        at(600),
      );
      expect(await clients.find(CLAUDE)).toMatchObject({
        name: 'Claude 2',
        uri: null,
        refreshAfter: at(900),
      });
    });

    it("deletes metadata documents' copies no user connected once stale past the cut; a connected one stays", async () => {
      const stale = 'https://tool.example/stale.json';
      const fresh = 'https://tool.example/fresh.json';
      await clients.saveDocument(
        stale,
        { name: 'Stale', uri: null, redirectUris: [CALLBACK] },
        at(300),
        T0,
      );
      await clients.saveDocument(
        fresh,
        { name: 'Fresh', uri: null, redirectUris: [CALLBACK] },
        at(5000),
        T0,
      );
      // CLAUDE (refresh_after at(300)) has a connection.
      await connect(await user());
      expect(await clients.pruneUnused(T0, at(1000))).toBe(1);
      expect(await clients.find(stale)).toBeNull();
      expect(await clients.find(fresh)).not.toBeNull();
      expect(await clients.find(CLAUDE)).not.toBeNull();
    });

    it('deletes registered clients older than the cut that no user connected; keeps connected and newer ones', async () => {
      const unused = 'jfm_0123456789abcdefghijkl';
      const connected = 'jfm_0123456789abcdefghijkm';
      const recent = 'jfm_0123456789abcdefghijkn';
      for (const id of [unused, connected])
        await clients.register(id, { name: null, uri: null, redirectUris: [CALLBACK] }, T0);
      await clients.register(recent, { name: null, uri: null, redirectUris: [CALLBACK] }, at(100));
      const userId = await user();
      await t.db
        .insertInto('mcp_grants')
        .values({
          user_id: userId,
          client_id: connected,
          scopes: ['shortlist:read'],
          resource: RESOURCE,
          created_at: T0,
        })
        .execute();
      expect(await clients.pruneUnused(at(50), T0)).toBe(1);
      expect(await clients.find(unused)).toBeNull();
      expect(await clients.find(connected)).not.toBeNull();
      expect(await clients.find(recent)).not.toBeNull();
      expect(await clients.find(CLAUDE)).not.toBeNull();
    });
  });

  describe('consent requests', () => {
    it('are found until they expire, and taken once', async () => {
      const id = sha256('jfq_x');
      await store.saveRequest(id, {
        clientId: CLAUDE,
        redirectUri: CALLBACK,
        codeChallenge: CHALLENGE,
        scopes: ['shortlist:read'],
        resource: RESOURCE,
        state: 's',
        createdAt: T0,
        expiresAt: at(600),
      });
      expect(await store.findRequest(id, at(10))).toMatchObject({ clientId: CLAUDE, state: 's' });
      expect(await store.findRequest(id, at(600))).toBeNull();
      const [a, b] = await Promise.all([
        store.takeRequest(id, at(10)),
        store.takeRequest(id, at(10)),
      ]);
      expect([a, b].filter((r) => r !== null)).toHaveLength(1);
      expect(await store.findRequest(id, at(10))).toBeNull();
    });
  });

  describe('codes', () => {
    it('a code is redeemed once: 10 trades at once make exactly one connection', async () => {
      const userId = await user();
      const code = await newCode(userId);
      const results = await Promise.all(
        Array.from({ length: 10 }, () => store.redeemCode(code, pair(), at(1))),
      );
      expect(results.filter((r) => r !== null)).toHaveLength(1);
      expect(await t.db.selectFrom('mcp_grants').select('id').execute()).toHaveLength(1);
      expect(await t.db.selectFrom('mcp_tokens').select('kind').orderBy('kind').execute()).toEqual([
        { kind: 'access' },
        { kind: 'refresh' },
      ]);
      expect(await store.findCode(code)).toMatchObject({
        usedAt: at(1),
        grantId: results.find((r) => r)!,
      });
    });

    it('an expired code is not redeemed', async () => {
      const code = await newCode(await user(), { expiresAt: at(60) });
      expect(await store.redeemCode(code, pair(), at(60))).toBeNull();
    });
  });

  describe('tokens', () => {
    it('an access token and a refresh token are found by hash, each only as its own kind, with their connection', async () => {
      const userId = await user();
      const c = await connect(userId);
      const found = await store.findAccessToken(c.access);
      expect(found).toEqual({
        grant: {
          id: c.grantId,
          userId,
          clientId: CLAUDE,
          scopes: ['shortlist:read', 'shortlist:write'],
          resource: RESOURCE,
          revokedAt: null,
        },
        expiresAt: c.accessExpiresAt,
        usedAt: null,
      });
      expect(await store.findAccessToken(c.refresh)).toBeNull();
      expect(await store.findRefreshToken(c.access)).toBeNull();
      expect((await store.findRefreshToken(c.refresh))?.grant.id).toBe(c.grantId);
    });

    it('a refresh token rotates once: 10 refreshes at once give one new pair', async () => {
      const c = await connect(await user());
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          store.rotateRefreshToken(c.refresh, c.grantId, pair(at(5)), at(5)),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await store.findRefreshToken(c.refresh))?.usedAt).toEqual(at(5));
      expect(await t.db.selectFrom('mcp_tokens').select('kind').execute()).toHaveLength(4);
    });

    it("rotating drops the connection's expired tokens, keeping the used refresh token until it expires", async () => {
      const c = await connect(await user());
      const later = at(2 * 3600);
      expect(await store.rotateRefreshToken(c.refresh, c.grantId, pair(later), later)).toBe(true);
      // The first access token expired after an hour and is gone; the used refresh token stays, for reuse detection.
      expect(await store.findAccessToken(c.access)).toBeNull();
      expect((await store.findRefreshToken(c.refresh))?.usedAt).toEqual(later);
    });

    it('revoking a connection is recorded once, with why', async () => {
      const c = await connect(await user());
      expect(await store.revokeGrant(c.grantId, 'refresh_reuse', at(9))).toBe(true);
      expect(await store.revokeGrant(c.grantId, 'user', at(10))).toBe(false);
      expect((await store.findAccessToken(c.access))?.grant.revokedAt).toEqual(at(9));
      const row = await t.db
        .selectFrom('mcp_grants')
        .select('revoked_reason')
        .executeTakeFirstOrThrow();
      expect(row.revoked_reason).toBe('refresh_reuse');
    });
  });

  describe('rate-limit counting', () => {
    it('counts 20 requests made at once as 1 to 20, each scope and key apart', async () => {
      const key = sha256('grant');
      const counts = await Promise.all(
        Array.from({ length: 20 }, () => store.count('connection', key, T0)),
      );
      expect([...counts].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
      expect(await store.count('registration', key, T0)).toBe(1);
      expect(await store.count('connection', sha256('other'), T0)).toBe(1);
    });

    it('a new window deletes windows over a day old', async () => {
      const key = sha256('grant');
      await store.count('connection', key, T0);
      await store.count('connection', key, at(25 * 3600));
      const rows = await t.db.selectFrom('mcp_rate_limits').select('window_start').execute();
      expect(rows).toEqual([{ window_start: at(25 * 3600) }]);
    });
  });

  describe('connections, per user (data rule 7)', () => {
    it("lists only the user's live connections, newest first, with the client's name", async () => {
      const ada = await user();
      const grace = await user();
      const first = await connect(ada);
      const second = await connect(ada);
      await connect(grace);
      await store.revokeGrant(first.grantId, 'user', at(2));
      expect(await connections.list(ada, at(2))).toEqual([
        {
          id: second.grantId,
          clientId: CLAUDE,
          clientKind: 'metadata_document',
          clientName: 'Claude',
          scopes: ['shortlist:read', 'shortlist:write'],
          connectedAt: at(1),
          expired: false,
        },
      ]);
    });

    it('a connection whose tokens have all expired is listed as expired, and Disconnect still removes it', async () => {
      const ada = await user();
      const c = await connect(ada);
      const day = 86400;
      const expiredOf = async (seconds: number) =>
        (await connections.list(ada, at(seconds))).map((x) => x.expired);

      // The access token lasts an hour, the refresh token 30 days: until then it can still be used.
      expect(await expiredOf(2 * 3600)).toEqual([false]);
      expect(await expiredOf(30 * day - 1)).toEqual([false]);
      expect(await expiredOf(30 * day)).toEqual([true]);

      // A used refresh token, kept for reuse detection, does not count: only its new pair does.
      const later = at(10 * day);
      const next = pair(later);
      expect(await store.rotateRefreshToken(c.refresh, c.grantId, next, later)).toBe(true);
      expect(await expiredOf(35 * day)).toEqual([false]);
      await t.db
        .updateTable('mcp_tokens')
        .set({ used_at: at(11 * day) })
        .where('token_hash', '=', next.refresh)
        .execute();
      expect(await expiredOf(11 * day + 3600)).toEqual([true]);

      // Once the daily clean-up has deleted its tokens, it is still listed, as expired.
      await t.db.deleteFrom('mcp_tokens').where('grant_id', '=', c.grantId).execute();
      expect(await expiredOf(12 * day)).toEqual([true]);

      expect(await connections.revoke(ada, c.grantId, 'user', at(12 * day))).toBe(true);
      expect(await connections.list(ada, at(12 * day))).toEqual([]);
    });

    it("another user's live tokens never make a connection look live", async () => {
      const ada = await user();
      const grace = await user();
      await connect(ada);
      const later = at(40 * 86400);
      const g = await connect(grace);
      // Grace's access token is re-dated to be live at that moment; Ada's tokens have all run out.
      await t.db
        .updateTable('mcp_tokens')
        .set({ created_at: later, expires_at: new Date(later.getTime() + 1800_000) })
        .where('grant_id', '=', g.grantId)
        .where('kind', '=', 'access')
        .execute();
      expect((await connections.list(ada, later)).map((x) => x.expired)).toEqual([true]);
      expect((await connections.list(grace, later)).map((x) => x.expired)).toEqual([false]);
    });

    it("a user cannot revoke another user's connection; revoking everything touches only their own", async () => {
      const ada = await user();
      const grace = await user();
      const a1 = await connect(ada);
      await connect(ada);
      const g = await connect(grace);
      expect(await connections.revoke(grace, a1.grantId, 'user', at(3))).toBe(false);
      expect((await store.findAccessToken(a1.access))?.grant.revokedAt).toBeNull();
      expect(await connections.revoke(ada, a1.grantId, 'user', at(3))).toBe(true);
      expect(await connections.revoke(ada, a1.grantId, 'user', at(3))).toBe(false);
      const untraded = await newCode(ada);
      const graceCode = await newCode(grace);
      expect(await connections.revokeAll(ada, 'logout_everywhere', at(4))).toBe(1);
      expect(await connections.list(ada, at(4))).toEqual([]);
      // A code approved but not yet traded is gone too, so it cannot become a new connection.
      expect(await store.findCode(untraded)).toBeNull();
      expect(await store.findCode(graceCode)).not.toBeNull();
      expect((await store.findAccessToken(g.access))?.grant.revokedAt).toBeNull();
    });
  });
});
