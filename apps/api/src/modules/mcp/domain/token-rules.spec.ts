import { describe, expect, it } from 'vitest';
import { judgeAccessToken, judgeRefreshToken } from './token-rules.js';

const now = new Date('2026-12-03T12:00:00Z');
const later = new Date('2026-12-03T13:00:00Z');
const earlier = new Date('2026-12-03T11:00:00Z');
const RESOURCE = 'https://jobs.example.com/api/mcp';

describe('an access token at /mcp', () => {
  const live = { expiresAt: later, revokedAt: null, resource: RESOURCE };

  it('is good while unexpired, its connection not revoked, and issued for this server', () => {
    expect(judgeAccessToken(live, RESOURCE, now)).toBe('ok');
  });

  it('is refused once expired: at its expiry time it is already expired', () => {
    expect(judgeAccessToken({ ...live, expiresAt: earlier }, RESOURCE, now)).toBe('expired');
    expect(judgeAccessToken({ ...live, expiresAt: now }, RESOURCE, now)).toBe('expired');
  });

  it('is refused once its connection is revoked, even before it expires', () => {
    expect(judgeAccessToken({ ...live, revokedAt: earlier }, RESOURCE, now)).toBe('revoked');
  });

  it('is refused when it was issued for another resource (RFC 8707: tokens are bound to one server)', () => {
    expect(
      judgeAccessToken({ ...live, resource: 'https://other.example/api/mcp' }, RESOURCE, now),
    ).toBe('wrong_resource');
  });
});

describe('a refresh token at the token endpoint (rotation with reuse detection)', () => {
  const fresh = { usedAt: null, expiresAt: later, revokedAt: null, clientId: 'client-a' };

  it('a fresh one is rotated: it is used up and a new pair is issued', () => {
    expect(judgeRefreshToken(fresh, 'client-a', now)).toBe('rotate');
  });

  it('one already used is a reuse: the whole connection is then revoked', () => {
    expect(judgeRefreshToken({ ...fresh, usedAt: earlier }, 'client-a', now)).toBe('reused');
    // Even when it is also expired, or sent by another client: a used token coming back means a copy exists.
    expect(
      judgeRefreshToken({ ...fresh, usedAt: earlier, expiresAt: earlier }, 'client-a', now),
    ).toBe('reused');
    expect(judgeRefreshToken({ ...fresh, usedAt: earlier }, 'client-b', now)).toBe('reused');
  });

  it('one whose connection is revoked is refused', () => {
    expect(judgeRefreshToken({ ...fresh, revokedAt: earlier }, 'client-a', now)).toBe('revoked');
    expect(
      judgeRefreshToken({ ...fresh, revokedAt: earlier, usedAt: earlier }, 'client-a', now),
    ).toBe('revoked');
  });

  it('one sent by another client than it was issued to is refused', () => {
    expect(judgeRefreshToken(fresh, 'client-b', now)).toBe('wrong_client');
  });

  it('one past its expiry is refused', () => {
    expect(judgeRefreshToken({ ...fresh, expiresAt: earlier }, 'client-a', now)).toBe('expired');
    expect(judgeRefreshToken({ ...fresh, expiresAt: now }, 'client-a', now)).toBe('expired');
  });
});
