import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** A new random secret: `bytes` random bytes as base64url (32 bytes = 43 characters). */
export function newSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** The SHA-256 of a secret, the only form one is stored in. */
export function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Whether a cookie value has the shape of a session token (32 bytes), before any lookup. */
export function isSessionToken(value: unknown): value is string {
  return typeof value === 'string' && SESSION_TOKEN.test(value);
}

/** A new email link: the token for the link, and what is stored (its selector and verifier hash). */
export interface EmailLink {
  /** "selector.verifier", sent in the link and never stored. */
  token: string;
  /** 16 random bytes, the row's lookup key. Not a secret on its own. */
  selector: string;
  /** SHA-256 of the 32-byte verifier. */
  verifierHash: Buffer;
}

/**
 * The link token is split in two, so the database lookup uses a value that grants nothing (the
 * selector) and the secret half is compared in constant time in code (`verifierMatches`).
 */
export function newEmailLink(): EmailLink {
  const selector = newSecret(16);
  const verifier = newSecret(32);
  return { token: `${selector}.${verifier}`, selector, verifierHash: sha256(verifier) };
}

const EMAIL_LINK_TOKEN = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

/** The selector and verifier of a link token, or null when it is not one this code made. */
export function splitEmailLinkToken(token: unknown): { selector: string; verifier: string } | null {
  if (typeof token !== 'string') return null;
  const match = EMAIL_LINK_TOKEN.exec(token);
  return match ? { selector: match[1]!, verifier: match[2]! } : null;
}

/** Whether a verifier hashes to the stored hash, compared in constant time. */
export function verifierMatches(verifier: string, storedHash: Buffer): boolean {
  const hash = sha256(verifier);
  return storedHash.length === hash.length && timingSafeEqual(hash, storedHash);
}
