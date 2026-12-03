import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { normalizeEmail } from './email.js';

/** One public key from a JWKS document (RFC 7517), as the provider publishes it. */
export interface Jwk {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

export interface IdTokenExpectations {
  /** The issuer spellings the provider uses; Google has two. */
  issuers: readonly string[];
  /** Our OAuth client id. */
  audience: string;
  /** The nonce stored when the sign-in started. */
  nonce: string;
}

export type IdTokenRefusal =
  | 'malformed'
  | 'algorithm'
  | 'unknown_key'
  | 'bad_signature'
  | 'issuer'
  | 'audience'
  | 'expired'
  | 'issued_in_future'
  | 'nonce'
  | 'subject'
  | 'email'
  | 'email_not_verified';

export type IdTokenResult =
  { ok: true; subject: string; email: string } | { ok: false; reason: IdTokenRefusal };

/** Clocks differ a little: a token is accepted up to a minute after its exp, or before its iat. */
export const CLOCK_SKEW_MS = 60_000;
/** Google's ID tokens are about 1 KB; a much longer value is refused before it is parsed. */
export const MAX_ID_TOKEN_LENGTH = 8192;
const MAX_SUBJECT_LENGTH = 255;

const BASE64URL = /^[A-Za-z0-9_-]*$/;

type Json = Record<string, unknown>;

function jsonPart(part: string): Json | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Json)
      : null;
  } catch {
    return null;
  }
}

function split(
  token: unknown,
): { header: Json; claims: Json; input: string; signature: string } | null {
  if (typeof token !== 'string' || token.length > MAX_ID_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((p) => BASE64URL.test(p))) return null;
  const [h, c, signature] = parts as [string, string, string];
  const header = jsonPart(h);
  const claims = jsonPart(c);
  if (!header || !claims) return null;
  return { header, claims, input: `${h}.${c}`, signature };
}

/** The key id in a token's header, so the caller can fetch the key set when it is new; else null. */
export function keyIdOf(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const kid = jsonPart(parts[0]!)?.kid;
  return typeof kid === 'string' ? kid : null;
}

function signingKey(keys: readonly Jwk[], kid: unknown): Jwk | null {
  if (typeof kid !== 'string') return null;
  return (
    keys.find(
      (k) =>
        k.kid === kid &&
        k.kty === 'RSA' &&
        (k.alg === undefined || k.alg === 'RS256') &&
        (k.use === undefined || k.use === 'sig'),
    ) ?? null
  );
}

function signatureHolds(input: string, signature: string, jwk: Jwk): boolean {
  try {
    const key = createPublicKey({ key: { ...jwk }, format: 'jwk' });
    return verifySignature('sha256', Buffer.from(input), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

function audienceHolds(claims: Json, audience: string): boolean {
  const { aud, azp } = claims;
  if (aud === audience) return true;
  // With several audiences, OpenID Connect Core 3.1.3.7 asks for azp, and it must be us.
  return Array.isArray(aud) && aud.includes(audience) && azp === audience;
}

/**
 * Checks an OpenID Connect ID token ourselves: RS256 only (never "none" or an HMAC that could be keyed
 * with the public key), signed by the listed key its header names, from a listed issuer, for our
 * client, not expired, carrying the nonce stored at the start, with a subject and a verified email.
 */
export function verifyIdToken(
  token: string,
  keys: readonly Jwk[],
  expected: IdTokenExpectations,
  now: Date,
): IdTokenResult {
  const refuse = (reason: IdTokenRefusal): IdTokenResult => ({ ok: false, reason });
  const parts = split(token);
  if (!parts) return refuse('malformed');
  const { header, claims, input, signature } = parts;

  if (header.alg !== 'RS256') return refuse('algorithm');
  const key = signingKey(keys, header.kid);
  if (!key) return refuse('unknown_key');
  if (!signatureHolds(input, signature, key)) return refuse('bad_signature');

  if (typeof claims.iss !== 'string' || !expected.issuers.includes(claims.iss))
    return refuse('issuer');
  if (!audienceHolds(claims, expected.audience)) return refuse('audience');
  const t = now.getTime();
  if (typeof claims.exp !== 'number' || t >= claims.exp * 1000 + CLOCK_SKEW_MS)
    return refuse('expired');
  if (typeof claims.iat !== 'number' || claims.iat * 1000 > t + CLOCK_SKEW_MS)
    return refuse('issued_in_future');
  if (claims.nonce !== expected.nonce) return refuse('nonce');

  const { sub } = claims;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > MAX_SUBJECT_LENGTH)
    return refuse('subject');
  const email = typeof claims.email === 'string' ? normalizeEmail(claims.email) : null;
  if (!email) return refuse('email');
  if (claims.email_verified !== true) return refuse('email_not_verified');
  return { ok: true, subject: sub, email };
}
