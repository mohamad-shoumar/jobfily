export interface Limit {
  max: number;
  windowMs: number;
}

/**
 * Rate limits, counted in Postgres in fixed windows so they hold across api instances:
 * - per connection (one user's grant to one client; its tokens rotate, the count does not reset);
 * - client registrations per IP, so no one fills the clients table.
 */
export const MCP_LIMITS = {
  connection: { max: 120, windowMs: 60_000 },
  registration: { max: 20, windowMs: 60 * 60_000 },
} as const satisfies Record<string, Limit>;

export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Whole seconds until the window `now` falls in ends, for Retry-After. */
export function retryAfterSeconds(now: Date, windowMs: number): number {
  const end = windowStart(now, windowMs).getTime() + windowMs;
  return Math.max(1, Math.ceil((end - now.getTime()) / 1000));
}
