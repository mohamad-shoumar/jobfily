import { sameResource } from './resource.js';

/** What /mcp knows about an access token it found by hash. */
export interface StoredAccessToken {
  expiresAt: Date;
  /** When its connection (the user's grant to the client) was revoked; null while live. */
  revokedAt: Date | null;
  /** The resource it was issued for (RFC 8707). */
  resource: string;
}

/**
 * Whether an access token lets a request through: unexpired, its connection live, and issued for
 * this server, never another resource (MCP spec: access token privilege restriction).
 */
export function judgeAccessToken(
  token: StoredAccessToken,
  resource: string,
  now: Date,
): 'ok' | 'expired' | 'revoked' | 'wrong_resource' {
  if (token.revokedAt !== null) return 'revoked';
  if (token.expiresAt <= now) return 'expired';
  if (!sameResource(token.resource, resource)) return 'wrong_resource';
  return 'ok';
}

/** What the token endpoint knows about a refresh token it found by hash. */
export interface StoredRefreshToken {
  /** When it was traded for a new pair; null while unused. */
  usedAt: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  clientId: string;
}

/**
 * Refresh tokens rotate (OAuth 2.1 section 4.3.1): each is used once. One that comes back after it
 * was used means two parties hold it, so the whole connection (every token of that grant) is revoked
 * and both must sign in again. A revoked connection, another client, or an expired token is refused.
 */
export function judgeRefreshToken(
  token: StoredRefreshToken,
  clientId: string,
  now: Date,
): 'rotate' | 'reused' | 'revoked' | 'wrong_client' | 'expired' {
  if (token.revokedAt !== null) return 'revoked';
  if (token.usedAt !== null) return 'reused';
  if (token.clientId !== clientId) return 'wrong_client';
  if (token.expiresAt <= now) return 'expired';
  return 'rotate';
}
