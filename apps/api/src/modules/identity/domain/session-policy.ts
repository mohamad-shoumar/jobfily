const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A session not used for this long ends (the sliding expiry). */
export const SESSION_IDLE_MS = 14 * DAY;
/** A session ends this long after sign-in, however much it is used (the absolute cap). */
export const SESSION_MAX_MS = 30 * DAY;
/**
 * A session row is written at most this often: a request within an hour of the last write reads
 * only (data rule 3). The sliding expiry is therefore up to an hour short, which is harmless.
 */
export const SESSION_TOUCH_MS = HOUR;

export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  absoluteExpiresAt: Date;
}

export interface SessionState extends SessionTimes {
  revokedAt: Date | null;
}

const plus = (at: Date, ms: number) => new Date(at.getTime() + ms);

export function newSessionTimes(now: Date): SessionTimes {
  return {
    createdAt: now,
    lastSeenAt: now,
    expiresAt: plus(now, SESSION_IDLE_MS),
    absoluteExpiresAt: plus(now, SESSION_MAX_MS),
  };
}

/** A session signs its user in until it is revoked, idles out or reaches its cap. */
export function isLive(session: SessionState, now: Date): boolean {
  const t = now.getTime();
  return (
    session.revokedAt === null &&
    t < session.expiresAt.getTime() &&
    t < session.absoluteExpiresAt.getTime()
  );
}

/**
 * What a request on a live session writes: null within an hour of the last write, else the new last
 * seen time and the expiry slid to 14 days from now, never past the cap.
 */
export function touch(
  session: SessionTimes,
  now: Date,
): { lastSeenAt: Date; expiresAt: Date } | null {
  if (now.getTime() - session.lastSeenAt.getTime() < SESSION_TOUCH_MS) return null;
  const slid = Math.min(now.getTime() + SESSION_IDLE_MS, session.absoluteExpiresAt.getTime());
  return { lastSeenAt: now, expiresAt: new Date(slid) };
}
