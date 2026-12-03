import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * The secrets the authorization server hands out. Each kind has a prefix, so a leaked one is easy to
 * recognise (and to scan for), and a value of one kind is never looked up as another. Only their
 * SHA-256 is stored.
 */
const KINDS = {
  access: { prefix: 'jfa_', bytes: 32 },
  refresh: { prefix: 'jfr_', bytes: 32 },
  code: { prefix: 'jfc_', bytes: 32 },
  /** A pending authorization request, named in the consent page's address. */
  consent: { prefix: 'jfq_', bytes: 32 },
  /** A registered client's id: not a secret, but not guessable either. */
  client: { prefix: 'jfm_', bytes: 16 },
} as const;
export type SecretKind = keyof typeof KINDS;

const SHAPES = Object.fromEntries(
  Object.entries(KINDS).map(([kind, { prefix, bytes }]) => [
    kind,
    new RegExp(`^${prefix}[A-Za-z0-9_-]{${Math.ceil((bytes * 4) / 3)}}$`),
  ]),
) as Record<SecretKind, RegExp>;

export function newSecretOf(kind: SecretKind): string {
  const { prefix, bytes } = KINDS[kind];
  return `${prefix}${randomBytes(bytes).toString('base64url')}`;
}

/** Whether a value has the shape of this kind of secret, checked before any lookup. */
export function isSecretOf(kind: SecretKind, value: unknown): value is string {
  return typeof value === 'string' && SHAPES[kind].test(value);
}

/** Short-lived access tokens limit what a leaked one can do (MCP spec, token theft). */
export const ACCESS_TOKEN_SECONDS = 60 * 60;
/** A refresh token is used once; each use gives a new one, good for another 30 days. */
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;
export const AUTHORIZATION_CODE_SECONDS = 60;
export const CONSENT_REQUEST_SECONDS = 10 * 60;

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

/** Whether a PKCE verifier hashes to the stored S256 challenge (RFC 7636 section 4.6), in constant time. */
export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !VERIFIER.test(verifier)) return false;
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const stored = Buffer.from(challenge);
  return computed.length === stored.length && timingSafeEqual(computed, stored);
}
