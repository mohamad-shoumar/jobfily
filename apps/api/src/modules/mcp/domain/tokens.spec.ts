import { describe, expect, it } from 'vitest';
import {
  ACCESS_TOKEN_SECONDS,
  AUTHORIZATION_CODE_SECONDS,
  CONSENT_REQUEST_SECONDS,
  REFRESH_TOKEN_SECONDS,
  isSecretOf,
  newSecretOf,
  pkceMatches,
} from './tokens.js';

describe('the secrets the authorization server hands out', () => {
  it('each kind has its own prefix and 32 random bytes, so a leaked one is easy to recognise', () => {
    expect(newSecretOf('access')).toMatch(/^jfa_[A-Za-z0-9_-]{43}$/);
    expect(newSecretOf('refresh')).toMatch(/^jfr_[A-Za-z0-9_-]{43}$/);
    expect(newSecretOf('code')).toMatch(/^jfc_[A-Za-z0-9_-]{43}$/);
    expect(newSecretOf('consent')).toMatch(/^jfq_[A-Za-z0-9_-]{43}$/);
    expect(newSecretOf('client')).toMatch(/^jfm_[A-Za-z0-9_-]{22}$/);
    expect(newSecretOf('access')).not.toBe(newSecretOf('access'));
  });

  it('a value is checked for its kind before any lookup: a refresh token is never an access token', () => {
    const access = newSecretOf('access');
    expect(isSecretOf('access', access)).toBe(true);
    expect(isSecretOf('refresh', access)).toBe(false);
    expect(isSecretOf('access', newSecretOf('refresh'))).toBe(false);
    expect(isSecretOf('access', `${access}x`)).toBe(false);
    expect(isSecretOf('access', access.slice(0, -1))).toBe(false);
    expect(isSecretOf('access', 42)).toBe(false);
    expect(isSecretOf('access', undefined)).toBe(false);
    expect(isSecretOf('client', newSecretOf('client'))).toBe(true);
  });

  it('access tokens live an hour, refresh tokens 30 days, codes a minute, consent requests 10 minutes', () => {
    expect(ACCESS_TOKEN_SECONDS).toBe(3600);
    expect(REFRESH_TOKEN_SECONDS).toBe(30 * 24 * 3600);
    expect(AUTHORIZATION_CODE_SECONDS).toBe(60);
    expect(CONSENT_REQUEST_SECONDS).toBe(600);
  });
});

describe('PKCE S256 check at the token endpoint (RFC 7636)', () => {
  it('the verifier of RFC 7636 appendix B matches its challenge', () => {
    expect(
      pkceMatches(
        'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      ),
    ).toBe(true);
  });

  it('another verifier, one of the wrong shape, or the challenge itself does not', () => {
    const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    expect(pkceMatches('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXK', challenge)).toBe(false);
    expect(pkceMatches(challenge, challenge)).toBe(false);
    expect(pkceMatches('short', challenge)).toBe(false);
    expect(pkceMatches('a'.repeat(129), challenge)).toBe(false);
    expect(pkceMatches(`dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk!`, challenge)).toBe(false);
    expect(pkceMatches(undefined, challenge)).toBe(false);
  });
});
