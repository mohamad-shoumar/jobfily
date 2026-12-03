import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { MemoryIdentity } from '../../../testing/identity-memory-ports.js';
import { newSecret, sha256 } from '../domain/secrets.js';
import { SESSION_IDLE_MS, SESSION_MAX_MS, newSessionTimes } from '../domain/session-policy.js';
import {
  ListSessions,
  LogOutEverywhere,
  ResolveSession,
  RevokeSession,
  startSession,
} from './sessions.js';

const NOW = new Date('2026-12-03T10:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe('sessions', () => {
  let store: MemoryIdentity;
  let ada: string;
  let grace: string;

  beforeEach(async () => {
    store = new MemoryIdentity(() => NOW);
    ada = (await store.userFor('email', 'ada@example.com', 'ada@example.com')).userId;
    grace = (await store.userFor('email', 'grace@example.com', 'grace@example.com')).userId;
  });

  const resolve = (token: unknown, now: Date) =>
    new ResolveSession(store, fixedClock(now)).execute(token);

  it('startSession stores the hash of a new 32-byte token and returns the token once', async () => {
    const session = await startSession(store, NOW, ada);
    expect(session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.absoluteExpiresAt).toEqual(later(SESSION_MAX_MS));
    expect(store.tokenHashes.get(sha256(session.token).toString('hex'))).toBe(session.sessionId);
    expect((await startSession(store, NOW, ada)).token).not.toBe(session.token);
  });

  describe('ResolveSession: who a cookie belongs to', () => {
    it('resolves a live session to its user', async () => {
      const { token, sessionId } = await startSession(store, NOW, ada);
      expect(await resolve(token, later(HOUR - 1))).toEqual({ userId: ada, sessionId });
    });

    it('writes nothing within an hour of the last write (data rule 3)', async () => {
      const { token } = await startSession(store, NOW, ada);
      await resolve(token, later(HOUR - 1));
      expect(store.touches).toEqual([]);
    });

    it('slides the expiry once an hour has passed', async () => {
      const { token, sessionId } = await startSession(store, NOW, ada);
      await resolve(token, later(HOUR));
      expect(store.touches).toEqual([
        { sessionId, lastSeenAt: later(HOUR), expiresAt: later(HOUR + SESSION_IDLE_MS) },
      ]);
    });

    it('keeps a session used every day alive past 14 days, until its 30-day cap', async () => {
      const { token } = await startSession(store, NOW, ada);
      for (let day = 1; day < 30; day++)
        expect(await resolve(token, later(day * DAY))).not.toBeNull();
      expect(await resolve(token, later(30 * DAY))).toBeNull();
    });

    it('ends a session not used for 14 days', async () => {
      const { token } = await startSession(store, NOW, ada);
      expect(await resolve(token, later(SESSION_IDLE_MS - 1))).not.toBeNull();
      const idle = await startSession(store, NOW, ada);
      expect(await resolve(idle.token, later(SESSION_IDLE_MS))).toBeNull();
    });

    it('a revoked session resolves to no one', async () => {
      const { token, sessionId } = await startSession(store, NOW, ada);
      await store.revoke(ada, sessionId, NOW);
      expect(await resolve(token, later(1))).toBeNull();
    });

    it('an unknown token, or one of the wrong shape, resolves to no one without a lookup', async () => {
      await startSession(store, NOW, ada);
      expect(await resolve(newSecret(), NOW)).toBeNull();
      store.findSession = async () => {
        throw new Error('looked up');
      };
      expect(await resolve('short', NOW)).toBeNull();
      expect(await resolve(undefined, NOW)).toBeNull();
    });
  });

  describe("a user's own sessions (per user: data rule 7)", () => {
    it('lists the live sessions, marking the current one', async () => {
      const a = await startSession(store, NOW, ada);
      const b = await startSession(store, later(HOUR), ada);
      await startSession(store, NOW, grace);
      const list = await new ListSessions(store, fixedClock(later(2 * HOUR))).execute(
        ada,
        b.sessionId,
      );
      expect(list).toEqual(
        expect.arrayContaining([
          {
            id: a.sessionId,
            createdAt: NOW,
            lastSeenAt: NOW,
            expiresAt: later(SESSION_IDLE_MS),
            current: false,
          },
          {
            id: b.sessionId,
            createdAt: later(HOUR),
            lastSeenAt: later(HOUR),
            expiresAt: later(HOUR + SESSION_IDLE_MS),
            current: true,
          },
        ]),
      );
      expect(list).toHaveLength(2);
    });

    it('revokes one of the user’s sessions', async () => {
      const a = await startSession(store, NOW, ada);
      expect(await new RevokeSession(store, fixedClock(later(1))).execute(ada, a.sessionId)).toBe(
        'revoked',
      );
      expect(store.sessions.find((s) => s.id === a.sessionId)!.revokedAt).toEqual(later(1));
    });

    it("another user's session is not found (404, not 403: eval 13) and stays live", async () => {
      const theirs = await startSession(store, NOW, grace);
      expect(await new RevokeSession(store, fixedClock(NOW)).execute(ada, theirs.sessionId)).toBe(
        'not_found',
      );
      expect(await resolve(theirs.token, later(1))).toEqual({
        userId: grace,
        sessionId: theirs.sessionId,
      });
    });
  });

  it('newSessionTimes is what startSession stores', async () => {
    const { sessionId } = await startSession(store, NOW, ada);
    const stored = store.sessions.find((s) => s.id === sessionId)!;
    expect(stored).toMatchObject(newSessionTimes(NOW));
  });

  it("logging out everywhere revokes every session of the user and their assistants' connections, and no one else's", async () => {
    const a1 = await startSession(store, NOW, ada);
    const a2 = await startSession(store, NOW, ada);
    const g = await startSession(store, NOW, grace);
    const disconnected: string[] = [];
    const apps = {
      disconnectAll: async (userId: string) => {
        disconnected.push(userId);
        return 2;
      },
    };
    expect(await new LogOutEverywhere(store, apps, fixedClock(later(1))).execute(ada)).toEqual({
      sessions: 2,
      connections: 2,
    });
    expect(disconnected).toEqual([ada]);
    expect(await resolve(a1.token, later(2))).toBeNull();
    expect(await resolve(a2.token, later(2))).toBeNull();
    expect(await resolve(g.token, later(2))).not.toBeNull();
  });
});
