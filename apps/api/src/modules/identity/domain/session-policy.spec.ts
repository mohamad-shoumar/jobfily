import { describe, expect, it } from 'vitest';
import {
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  SESSION_TOUCH_MS,
  isLive,
  newSessionTimes,
  touch,
} from './session-policy.js';

const T0 = new Date('2026-12-03T10:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('session lifetime: sliding expiry with an absolute cap', () => {
  it('the limits: 14 idle days, 30 days at most, written at most once an hour', () => {
    expect([SESSION_IDLE_MS, SESSION_MAX_MS, SESSION_TOUCH_MS]).toEqual([14 * DAY, 30 * DAY, HOUR]);
  });

  it('a new session is seen now, ends after 14 idle days and 30 days at most', () => {
    expect(newSessionTimes(T0)).toEqual({
      createdAt: T0,
      lastSeenAt: T0,
      expiresAt: at(14 * DAY),
      absoluteExpiresAt: at(30 * DAY),
    });
  });

  describe('isLive', () => {
    const session = { ...newSessionTimes(T0), revokedAt: null };

    it('is live before its sliding expiry', () => {
      expect(isLive(session, at(14 * DAY - 1))).toBe(true);
    });

    it('is not live at its sliding expiry or after', () => {
      expect(isLive(session, at(14 * DAY))).toBe(false);
      expect(isLive(session, at(15 * DAY))).toBe(false);
    });

    it('is not live once revoked (logged out), even before it expires', () => {
      expect(isLive({ ...session, revokedAt: at(HOUR) }, at(2 * HOUR))).toBe(false);
    });

    it('is not live at its absolute cap, even if the sliding expiry says otherwise', () => {
      const stretched = { ...session, expiresAt: at(31 * DAY) };
      expect(isLive(stretched, at(30 * DAY - 1))).toBe(true);
      expect(isLive(stretched, at(30 * DAY))).toBe(false);
    });
  });

  describe('touch: what a request writes', () => {
    const session = { ...newSessionTimes(T0), revokedAt: null };

    it('writes nothing within an hour of the last write (data rule 3)', () => {
      expect(touch(session, at(HOUR - 1))).toBeNull();
    });

    it('slides the expiry 14 days past now once an hour has passed', () => {
      expect(touch(session, at(HOUR))).toEqual({
        lastSeenAt: at(HOUR),
        expiresAt: at(HOUR + 14 * DAY),
      });
    });

    it('never slides past the absolute cap', () => {
      const late = { ...session, lastSeenAt: at(20 * DAY), expiresAt: at(30 * DAY) };
      expect(touch(late, at(25 * DAY))).toEqual({
        lastSeenAt: at(25 * DAY),
        expiresAt: at(30 * DAY),
      });
    });
  });
});
