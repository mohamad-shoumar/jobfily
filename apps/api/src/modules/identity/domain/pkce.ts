import { createHash } from 'node:crypto';
import { newSecret } from './secrets.js';

/** The S256 code challenge for a verifier (RFC 7636 section 4.2). */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** A new PKCE pair: 32 random bytes as the verifier (43 characters), and its challenge. */
export function newPkce(): { verifier: string; challenge: string } {
  const verifier = newSecret(32);
  return { verifier, challenge: pkceChallenge(verifier) };
}
