import type { RateLimitScope } from './providers.js';

export interface RateLimit {
  max: number;
  windowMs: number;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/**
 * Email links a sender may ask for: per address, so no one can flood a mailbox, and per IP, so one
 * client cannot send links to many addresses. Fixed windows: a burst across a window boundary can
 * reach twice the limit, which is acceptable here.
 */
export const EMAIL_LINK_LIMITS: Record<RateLimitScope, RateLimit> = {
  email: { max: 5, windowMs: FIFTEEN_MINUTES },
  ip: { max: 30, windowMs: FIFTEEN_MINUTES },
};

/** The start of the fixed window `now` falls in. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Whether a request that brought the window's count to `hits` is over the limit. */
export function overLimit(hits: number, max: number): boolean {
  return hits > max;
}
