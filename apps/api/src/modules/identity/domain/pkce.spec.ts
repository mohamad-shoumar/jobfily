import { describe, expect, it } from 'vitest';
import { newPkce, pkceChallenge } from './pkce.js';

describe('PKCE (RFC 7636, S256)', () => {
  it('the challenge is base64url(SHA-256(verifier)), as in the RFC 7636 appendix B example', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('a new verifier is 43 base64url characters (the shortest the RFC allows), with its challenge', () => {
    const { verifier, challenge } = newPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(pkceChallenge(verifier));
    expect(newPkce().verifier).not.toBe(verifier);
  });
});
