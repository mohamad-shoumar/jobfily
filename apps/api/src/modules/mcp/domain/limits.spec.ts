import { describe, expect, it } from 'vitest';
import { MCP_LIMITS, retryAfterSeconds, windowStart } from './limits.js';

describe('rate limits on the MCP server and the registration endpoint', () => {
  it('120 requests a minute per connection, and 20 client registrations an hour per IP', () => {
    expect(MCP_LIMITS.connection).toEqual({ max: 120, windowMs: 60_000 });
    expect(MCP_LIMITS.registration).toEqual({ max: 20, windowMs: 3_600_000 });
  });

  it('20 authorization requests a minute per IP: a connect is one or two, and each may fetch a metadata document', () => {
    expect(MCP_LIMITS.authorize).toEqual({ max: 20, windowMs: 60_000 });
  });

  it('a fixed window starts at the last whole window before now', () => {
    expect(windowStart(new Date('2026-12-03T12:34:56.789Z'), 60_000)).toEqual(
      new Date('2026-12-03T12:34:00Z'),
    );
    expect(windowStart(new Date('2026-12-03T12:34:00Z'), 60_000)).toEqual(
      new Date('2026-12-03T12:34:00Z'),
    );
    expect(windowStart(new Date('2026-12-03T12:34:56Z'), 3_600_000)).toEqual(
      new Date('2026-12-03T12:00:00Z'),
    );
  });

  it('Retry-After is the whole seconds until the window ends, at least 1', () => {
    expect(retryAfterSeconds(new Date('2026-12-03T12:34:56.200Z'), 60_000)).toBe(4);
    expect(retryAfterSeconds(new Date('2026-12-03T12:34:00Z'), 60_000)).toBe(60);
    expect(retryAfterSeconds(new Date('2026-12-03T12:34:59.999Z'), 60_000)).toBe(1);
  });
});
