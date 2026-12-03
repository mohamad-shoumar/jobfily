import { describe, expect, it } from 'vitest';
import { EMAIL_LINK_LIMITS, overLimit, windowStart } from './rate-limit.js';

const MINUTE = 60_000;

describe('email-link rate limits', () => {
  it('5 links per email and 30 per IP in each 15 minutes', () => {
    expect(EMAIL_LINK_LIMITS).toEqual({
      email: { max: 5, windowMs: 15 * MINUTE },
      ip: { max: 30, windowMs: 15 * MINUTE },
    });
  });

  it('windows are fixed and start on a multiple of their length since the epoch', () => {
    expect(windowStart(new Date('2026-12-03T10:14:59.999Z'), 15 * MINUTE)).toEqual(
      new Date('2026-12-03T10:00:00Z'),
    );
    expect(windowStart(new Date('2026-12-03T10:15:00Z'), 15 * MINUTE)).toEqual(
      new Date('2026-12-03T10:15:00Z'),
    );
  });

  it('the max-th request in a window passes and the next is refused', () => {
    expect(overLimit(5, 5)).toBe(false);
    expect(overLimit(6, 5)).toBe(true);
  });
});
