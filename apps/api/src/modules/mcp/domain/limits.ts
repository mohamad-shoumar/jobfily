export interface Limit {
  max: number;
  windowMs: number;
}

/**
 * Rate limits, counted in Postgres in fixed windows so they hold across api instances:
 * - per connection (one user's grant to one client; its tokens rotate, the count does not reset);
 * - client registrations per IP, so no one fills the clients table;
 * - authorization requests per IP, so no one without an account can make the server fetch metadata
 *   documents in a loop. Connecting an assistant is one request (two or three when the user tries
 *   again, or connects Claude and ChatGPT one after the other), so 20 a minute leaves room for several
 *   people behind one address, and holds one address to 20 outbound fetches a minute. A request kept
 *   for the consent page lives 10 minutes, so this window is a minute, not registration's hour.
 */
export const MCP_LIMITS = {
  connection: { max: 120, windowMs: 60_000 },
  registration: { max: 20, windowMs: 60 * 60_000 },
  authorize: { max: 20, windowMs: 60_000 },
} as const satisfies Record<string, Limit>;

/** The messages of one batch all run at once, so this is also how much of the server one request takes. */
export const MAX_BATCH = 10;

export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Whole seconds until the window `now` falls in ends, for Retry-After. */
export function retryAfterSeconds(now: Date, windowMs: number): number {
  const end = windowStart(now, windowMs).getTime() + windowMs;
  return Math.max(1, Math.ceil((end - now.getTime()) / 1000));
}
