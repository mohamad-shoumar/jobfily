import type { Clock } from '../../../shared/clock.js';
import { isSessionToken, newSecret, sha256 } from '../domain/secrets.js';
import { isLive, newSessionTimes, touch } from '../domain/session-policy.js';
import type { ConnectedApps } from './ports/connected-apps.js';
import type { SessionSummary, Sessions } from './ports/sessions.js';
import type { SignInStore } from './ports/sign-in-store.js';

/** A session just made: the token goes in the cookie and is never stored or shown again. */
export interface NewSession {
  token: string;
  sessionId: string;
  /** When the cookie should expire: the session's absolute cap. */
  absoluteExpiresAt: Date;
}

/** Makes a session for a user who has just proved who they are. */
export async function startSession(
  store: SignInStore,
  now: Date,
  userId: string,
): Promise<NewSession> {
  const token = newSecret();
  const times = newSessionTimes(now);
  const sessionId = await store.createSession(userId, sha256(token), times);
  return { token, sessionId, absoluteExpiresAt: times.absoluteExpiresAt };
}

export interface CurrentUser {
  userId: string;
  sessionId: string;
}

/** Who a session cookie belongs to, or null when it signs no one in. */
export class ResolveSession {
  constructor(
    private readonly store: SignInStore,
    private readonly clock: Clock,
  ) {}

  async execute(token: unknown): Promise<CurrentUser | null> {
    if (!isSessionToken(token)) return null;
    const session = await this.store.findSession(sha256(token));
    const now = this.clock.now();
    if (!session || !isLive(session, now)) return null;
    const moved = touch(session, now);
    if (moved) await this.store.touchSession(session.id, moved);
    return { userId: session.userId, sessionId: session.id };
  }
}

/** The signed-in user's live sessions, the one making the request marked. */
export class ListSessions {
  constructor(
    private readonly sessions: Sessions,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    currentSessionId: string,
  ): Promise<(SessionSummary & { current: boolean })[]> {
    const list = await this.sessions.list(userId, this.clock.now());
    return list.map((s) => ({ ...s, current: s.id === currentSessionId }));
  }
}

/**
 * Revokes one of the user's sessions: logging out is revoking the current one. A session of another
 * user is "not_found", exactly as if it did not exist (eval 13: 404, never 403).
 */
export class RevokeSession {
  constructor(
    private readonly sessions: Sessions,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, sessionId: string): Promise<'revoked' | 'not_found'> {
    return (await this.sessions.revoke(userId, sessionId, this.clock.now()))
      ? 'revoked'
      : 'not_found';
  }
}

/**
 * Logs the user out everywhere: every session (this browser's included) and every assistant
 * connected over MCP, whose tokens stop working at once.
 */
export class LogOutEverywhere {
  constructor(
    private readonly sessions: Sessions,
    private readonly apps: ConnectedApps,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string): Promise<{ sessions: number; connections: number }> {
    const now = this.clock.now();
    return {
      sessions: await this.sessions.revokeAll(userId, now),
      connections: await this.apps.disconnectAll(userId, now),
    };
  }
}
