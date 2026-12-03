import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UserScopeError } from '../../../database/user-scope.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { newSecret, sha256 } from '../domain/secrets.js';
import { newSessionTimes } from '../domain/session-policy.js';
import { KyselyAccounts } from './kysely-accounts.js';
import { KyselySessions } from './kysely-sessions.js';
import { KyselySignInStore } from './kysely-sign-in-store.js';

const T0 = new Date('2026-12-03T10:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('identity stores on real Postgres 16', () => {
  let t: TestDatabase;
  let store: KyselySignInStore;
  let accounts: KyselyAccounts;
  let sessions: KyselySessions;

  beforeAll(async () => {
    t = await createTestDatabase();
    store = new KyselySignInStore(t.db);
    accounts = new KyselyAccounts(t.db);
    sessions = new KyselySessions(t.db);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users, email_sign_in_tokens, google_sign_in_attempts, sign_in_rate_limits cascade`.execute(
      t.db,
    );
  });

  const count = async (table: 'users' | 'user_identities' | 'sessions' | 'email_sign_in_tokens') =>
    Number(
      (
        await t.db
          .selectFrom(table)
          .select((eb) => eb.fn.countAll<string>().as('n'))
          .executeTakeFirstOrThrow()
      ).n,
    );

  describe('rate-limit counting', () => {
    it('counts 20 requests made at once as 1 to 20, each once', async () => {
      const key = sha256('ada@example.com');
      const counts = await Promise.all(
        Array.from({ length: 20 }, () => store.countRequest('email', key, T0)),
      );
      expect([...counts].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
    });

    it('counts each scope, key and window apart', async () => {
      const key = sha256('x');
      expect(await store.countRequest('email', key, T0)).toBe(1);
      expect(await store.countRequest('ip', key, T0)).toBe(1);
      expect(await store.countRequest('email', sha256('y'), T0)).toBe(1);
      expect(await store.countRequest('email', key, at(15 * MINUTE))).toBe(1);
      expect(await store.countRequest('email', key, T0)).toBe(2);
    });
  });

  describe('email links', () => {
    const save = (selector = 'sel-1', expiresAt = at(15 * MINUTE)) =>
      store.saveEmailLink({
        selector,
        verifierHash: sha256('verifier'),
        email: 'ada@example.com',
        createdAt: T0,
        expiresAt,
      });

    it('finds a link by its selector, with its hash and times', async () => {
      await save();
      expect(await store.findEmailLink('sel-1')).toEqual({
        id: expect.any(String),
        email: 'ada@example.com',
        verifierHash: sha256('verifier'),
        expiresAt: at(15 * MINUTE),
        usedAt: null,
      });
      expect(await store.findEmailLink('sel-2')).toBeNull();
    });

    it('marks a link used once; ten uses at once give exactly one success', async () => {
      await save();
      const { id } = (await store.findEmailLink('sel-1'))!;
      const wins = await Promise.all(
        Array.from({ length: 10 }, () => store.useEmailLink(id, at(MINUTE))),
      );
      expect(wins.filter(Boolean)).toHaveLength(1);
      expect((await store.findEmailLink('sel-1'))!.usedAt).toEqual(at(MINUTE));
    });

    it('does not mark an expired link used', async () => {
      await save();
      const { id } = (await store.findEmailLink('sel-1'))!;
      expect(await store.useEmailLink(id, at(15 * MINUTE))).toBe(false);
    });
  });

  describe('Google attempts', () => {
    it('gives an attempt back once, by its state hash', async () => {
      const attempt = {
        stateHash: sha256('state'),
        nonce: 'n',
        codeVerifier: 'v',
        createdAt: T0,
        expiresAt: at(10 * MINUTE),
      };
      await store.saveGoogleAttempt(attempt);
      expect(await store.takeGoogleAttempt(sha256('other'))).toBeNull();
      expect(await store.takeGoogleAttempt(sha256('state'))).toEqual({
        nonce: 'n',
        codeVerifier: 'v',
        expiresAt: at(10 * MINUTE),
      });
      expect(await store.takeGoogleAttempt(sha256('state'))).toBeNull();
    });
  });

  it('pruneExpired removes expired links and attempts and windows over a day old, and nothing else', async () => {
    for (const [selector, expiresAt] of [
      ['gone', at(15 * MINUTE)],
      ['kept', at(30 * MINUTE)],
    ] as const) {
      await store.saveEmailLink({
        selector,
        verifierHash: sha256(selector),
        email: 'ada@example.com',
        createdAt: new Date(expiresAt.getTime() - 15 * MINUTE),
        expiresAt,
      });
    }
    for (const [state, createdAt] of [
      ['gone', T0],
      ['kept', at(10 * MINUTE)],
    ] as const) {
      await store.saveGoogleAttempt({
        stateHash: sha256(state),
        nonce: 'n',
        codeVerifier: 'v',
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 10 * MINUTE),
      });
    }
    // A day before the prune, give or take a millisecond.
    await store.countRequest('ip', sha256('old'), at(15 * MINUTE - DAY - 1));
    await store.countRequest('ip', sha256('new'), at(15 * MINUTE - DAY));

    await store.pruneExpired(at(15 * MINUTE));

    expect(await store.findEmailLink('gone')).toBeNull();
    expect(await store.findEmailLink('kept')).not.toBeNull();
    expect(await store.takeGoogleAttempt(sha256('gone'))).toBeNull();
    expect(await store.takeGoogleAttempt(sha256('kept'))).not.toBeNull();
    const windows = await t.db.selectFrom('sign_in_rate_limits').select('key_hash').execute();
    expect(windows.map((w) => w.key_hash)).toEqual([sha256('new')]);
  });

  describe('userFor: which user a proof of identity signs in', () => {
    it('makes a user and its identity for a new subject', async () => {
      const user = await store.userFor('email', 'ada@example.com', 'ada@example.com');
      expect(user).toEqual({ userId: expect.any(String), email: 'ada@example.com' });
      expect(await count('users')).toBe(1);
      expect(await count('user_identities')).toBe(1);
    });

    it('a subject seen before keeps its user, even with a new email', async () => {
      const first = await store.userFor('google', '1001', 'ada@example.com');
      expect(await store.userFor('google', '1001', 'ada.new@example.com')).toEqual(first);
      expect(await count('users')).toBe(1);
    });

    it('a new provider with the same verified email joins that user', async () => {
      const byEmail = await store.userFor('email', 'ada@example.com', 'ada@example.com');
      expect(await store.userFor('google', '1001', 'ada@example.com')).toEqual(byEmail);
      expect(await count('user_identities')).toBe(2);
    });

    it('ten first sign-ins of one address at once, by link and by Google, make one user', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          i % 2
            ? store.userFor('email', 'ada@example.com', 'ada@example.com')
            : store.userFor('google', '1001', 'ada@example.com'),
        ),
      );
      expect(new Set(results.map((r) => r.userId)).size).toBe(1);
      expect(await count('users')).toBe(1);
      expect(await count('user_identities')).toBe(2);
    });
  });

  describe('sessions', () => {
    let ada: string;
    let grace: string;

    beforeEach(async () => {
      ada = (await store.userFor('email', 'ada@example.com', 'ada@example.com')).userId;
      grace = (await store.userFor('email', 'grace@example.com', 'grace@example.com')).userId;
    });

    it('finds a session by its token hash only', async () => {
      const token = newSecret();
      const id = await store.createSession(ada, sha256(token), newSessionTimes(T0));
      expect(await store.findSession(sha256(token))).toEqual({
        id,
        userId: ada,
        ...newSessionTimes(T0),
        revokedAt: null,
      });
      expect(await store.findSession(sha256(newSecret()))).toBeNull();
      const stored = await t.db
        .selectFrom('sessions')
        .select('token_hash')
        .executeTakeFirstOrThrow();
      expect(stored.token_hash.toString('base64url')).not.toBe(token);
    });

    it('touchSession moves last seen and the expiry', async () => {
      const id = await store.createSession(ada, sha256('a'), newSessionTimes(T0));
      await store.touchSession(id, { lastSeenAt: at(DAY), expiresAt: at(15 * DAY) });
      expect(await store.findSession(sha256('a'))).toMatchObject({
        lastSeenAt: at(DAY),
        expiresAt: at(15 * DAY),
      });
    });

    it("a new session clears the user's revoked and expired sessions, and no one else's", async () => {
      const revoked = await store.createSession(ada, sha256('revoked'), newSessionTimes(T0));
      await sessions.revoke(ada, revoked, at(1));
      await store.createSession(ada, sha256('idle'), newSessionTimes(at(-20 * DAY)));
      await store.createSession(ada, sha256('live'), newSessionTimes(at(-DAY)));
      await store.createSession(grace, sha256('grace-idle'), newSessionTimes(at(-20 * DAY)));

      await store.createSession(ada, sha256('new'), newSessionTimes(T0));

      for (const gone of ['revoked', 'idle'])
        expect(await store.findSession(sha256(gone))).toBeNull();
      for (const kept of ['live', 'grace-idle', 'new'])
        expect(await store.findSession(sha256(kept))).not.toBeNull();
    });

    it("lists a user's live sessions, newest first, and none of another user's", async () => {
      const older = await store.createSession(ada, sha256('1'), newSessionTimes(at(-DAY)));
      const newer = await store.createSession(ada, sha256('2'), newSessionTimes(T0));
      const gone = await store.createSession(ada, sha256('3'), newSessionTimes(T0));
      await sessions.revoke(ada, gone, T0);
      await store.createSession(grace, sha256('4'), newSessionTimes(T0));
      expect((await sessions.list(ada, at(MINUTE))).map((s) => s.id)).toEqual([newer, older]);
      expect((await sessions.list(ada, at(MINUTE)))[0]).toEqual({
        id: newer,
        createdAt: T0,
        lastSeenAt: T0,
        expiresAt: newSessionTimes(T0).expiresAt,
      });
    });

    it("revokes the user's own live session once; another user's session, or no uuid, is not found", async () => {
      const mine = await store.createSession(ada, sha256('mine'), newSessionTimes(T0));
      const theirs = await store.createSession(grace, sha256('theirs'), newSessionTimes(T0));
      expect(await sessions.revoke(ada, theirs, at(1))).toBe(false);
      expect(await sessions.revoke(ada, 'not-a-uuid', at(1))).toBe(false);
      expect(await sessions.revoke(ada, mine, at(1))).toBe(true);
      expect(await sessions.revoke(ada, mine, at(2))).toBe(false);
      expect((await store.findSession(sha256('theirs')))!.revokedAt).toBeNull();
    });
  });

  describe('accounts', () => {
    it("finds the user's own account", async () => {
      const { userId } = await store.userFor('email', 'ada@example.com', 'ada@example.com');
      expect(await accounts.find(userId)).toEqual({
        id: userId,
        email: 'ada@example.com',
        createdAt: expect.any(Date),
      });
      expect(await accounts.find('6f1c1d2e-0000-4000-8000-000000000001')).toBeNull();
      expect(await accounts.find('not-a-uuid')).toBeNull();
    });

    it('deletes the user with its identities and sessions, and the rows keyed by its email', async () => {
      const ada = await store.userFor('email', 'ada@example.com', 'ada@example.com');
      await store.userFor('google', '1001', 'ada@example.com');
      await store.createSession(ada.userId, sha256('s'), newSessionTimes(T0));
      await store.saveEmailLink({
        selector: 'pending',
        verifierHash: sha256('v'),
        email: 'ada@example.com',
        createdAt: T0,
        expiresAt: at(MINUTE),
      });
      await store.countRequest('email', sha256('ada@example.com'), T0);
      const grace = await store.userFor('email', 'grace@example.com', 'grace@example.com');
      await store.countRequest('email', sha256('grace@example.com'), T0);

      expect(await accounts.delete(ada.userId)).toBe(true);

      expect(await accounts.find(ada.userId)).toBeNull();
      expect(await count('user_identities')).toBe(1);
      expect(await count('sessions')).toBe(0);
      expect(await count('email_sign_in_tokens')).toBe(0);
      const windows = await t.db.selectFrom('sign_in_rate_limits').select('key_hash').execute();
      expect(windows.map((w) => w.key_hash)).toEqual([sha256('grace@example.com')]);
      expect(await accounts.find(grace.userId)).not.toBeNull();
      expect(await accounts.delete(ada.userId)).toBe(false);
    });
  });

  it('the per-user repositories run on the user-scope guard', async () => {
    const guarded = sessions as unknown as { db: typeof t.db };
    await expect(guarded.db.selectFrom('sessions').selectAll().execute()).rejects.toThrow(
      UserScopeError,
    );
    const account = accounts as unknown as { db: typeof t.db };
    await expect(account.db.selectFrom('users').selectAll().execute()).rejects.toThrow(
      UserScopeError,
    );
  });
});
