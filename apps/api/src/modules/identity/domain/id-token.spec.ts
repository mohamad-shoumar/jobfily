import { createHmac, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CLOCK_SKEW_MS,
  keyIdOf,
  MAX_ID_TOKEN_LENGTH,
  verifyIdToken,
  type Jwk,
} from './id-token.js';

// No real Google ID token can be used: each one names a real person and expires within an hour.
// These are made the way Google makes them (RS256, a key id in the header), with a key made here.
const ISSUER = 'https://accounts.google.com';
const CLIENT = 'client-123.apps.googleusercontent.com';
const NOW = new Date('2026-12-03T10:00:00Z');
const NOW_S = NOW.getTime() / 1000;

function keyPair(kid: string): { privateKey: KeyObject; jwk: Jwk } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKey,
    jwk: { ...(publicKey.export({ format: 'jwk' }) as Jwk), kid, alg: 'RS256', use: 'sig' },
  };
}

const KEY = keyPair('key-1');
const OTHER = keyPair('key-2');

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
  key: KeyObject = KEY.privateKey,
): string {
  const input = `${b64({ alg: 'RS256', kid: 'key-1', typ: 'JWT', ...header })}.${b64({
    iss: ISSUER,
    aud: CLIENT,
    sub: '110169484474386276334',
    email: 'Ada@Example.com',
    email_verified: true,
    nonce: 'nonce-1',
    iat: NOW_S - 10,
    exp: NOW_S + 3600,
    ...claims,
  })}`;
  return `${input}.${sign('sha256', Buffer.from(input), key).toString('base64url')}`;
}

const expected = { issuers: [ISSUER, 'accounts.google.com'], audience: CLIENT, nonce: 'nonce-1' };
const verify = (t: string, keys: Jwk[] = [KEY.jwk, OTHER.jwk], now = NOW) =>
  verifyIdToken(t, keys, expected, now);

describe('verifyIdToken: Google ID tokens are checked by us, not trusted', () => {
  it('accepts a token signed by a listed key, giving the subject and the normalized email', () => {
    expect(verify(token())).toEqual({
      ok: true,
      subject: '110169484474386276334',
      email: 'ada@example.com',
    });
  });

  it('accepts either issuer spelling Google uses', () => {
    expect(verify(token({ iss: 'accounts.google.com' })).ok).toBe(true);
  });

  it('accepts an audience list that holds our client id when azp is our client id', () => {
    expect(verify(token({ aud: [CLIENT, 'other'], azp: CLIENT })).ok).toBe(true);
  });

  it.each([
    ['another issuer', { iss: 'https://evil.example' }, 'issuer'],
    ['no issuer', { iss: undefined }, 'issuer'],
    ['another audience', { aud: 'other-client' }, 'audience'],
    ['an audience list without azp', { aud: [CLIENT, 'other'] }, 'audience'],
    ['an audience list whose azp is another client', { aud: [CLIENT, 'x'], azp: 'x' }, 'audience'],
    ['an audience list without us', { aud: ['x', 'y'], azp: CLIENT }, 'audience'],
    ['another nonce (a replayed token)', { nonce: 'nonce-2' }, 'nonce'],
    ['no nonce', { nonce: undefined }, 'nonce'],
    ['an unverified email', { email_verified: false }, 'email_not_verified'],
    ['email_verified as the string "true"', { email_verified: 'true' }, 'email_not_verified'],
    ['no email', { email: undefined }, 'email'],
    ['an email that is not an address', { email: 'not-an-email' }, 'email'],
    ['no subject', { sub: undefined }, 'subject'],
    ['an empty subject', { sub: '' }, 'subject'],
    ['a subject longer than 255 characters', { sub: 'x'.repeat(256) }, 'subject'],
    ['a numeric subject', { sub: 42 }, 'subject'],
    ['no expiry', { exp: undefined }, 'expired'],
    ['an expiry as a string', { exp: String(NOW_S + 3600) }, 'expired'],
    ['no issue time', { iat: undefined }, 'issued_in_future'],
    ['an issue time in the future', { iat: NOW_S + 120 }, 'issued_in_future'],
  ])('refuses a token with %s', (_case, claims, reason) => {
    expect(verify(token(claims))).toEqual({ ok: false, reason });
  });

  describe('expiry, with a minute of clock skew', () => {
    it('accepts a token that expired less than a minute ago', () => {
      expect(CLOCK_SKEW_MS).toBe(60_000);
      expect(verify(token({ exp: NOW_S - 59 })).ok).toBe(true);
    });

    it('refuses one that expired a minute ago or more', () => {
      expect(verify(token({ exp: NOW_S - 60 }))).toEqual({ ok: false, reason: 'expired' });
    });

    it('accepts one issued up to a minute in the future, and refuses later', () => {
      expect(verify(token({ iat: NOW_S + 60 })).ok).toBe(true);
      expect(verify(token({ iat: NOW_S + 61 }))).toEqual({ ok: false, reason: 'issued_in_future' });
    });
  });

  describe('the signature', () => {
    it('refuses a token signed by a key that is not listed', () => {
      const stranger = keyPair('key-1');
      expect(verify(token({}, {}, stranger.privateKey))).toEqual({
        ok: false,
        reason: 'bad_signature',
      });
    });

    it('refuses a token whose claims were changed after signing', () => {
      const [h, , s] = token().split('.');
      const forged = `${h}.${b64({ iss: ISSUER, aud: CLIENT, sub: 'someone-else', email: 'eve@example.com', email_verified: true, nonce: 'nonce-1', iat: NOW_S, exp: NOW_S + 60 })}.${s}`;
      expect(verify(forged)).toEqual({ ok: false, reason: 'bad_signature' });
    });

    it('uses the key named by kid: a token from key-2 names key-2', () => {
      expect(verify(token({}, { kid: 'key-2' }, OTHER.privateKey)).ok).toBe(true);
      expect(verify(token({}, { kid: 'key-1' }, OTHER.privateKey))).toEqual({
        ok: false,
        reason: 'bad_signature',
      });
    });

    it('refuses a kid that no listed key has', () => {
      expect(verify(token({}, { kid: 'key-9' }))).toEqual({ ok: false, reason: 'unknown_key' });
      expect(verify(token(), [OTHER.jwk])).toEqual({ ok: false, reason: 'unknown_key' });
    });

    it('refuses a token with no kid', () => {
      expect(verify(token({}, { kid: undefined }))).toEqual({ ok: false, reason: 'unknown_key' });
    });

    it('refuses a listed key that is not an RS256 signing key', () => {
      expect(verify(token(), [{ ...KEY.jwk, use: 'enc' }])).toEqual({
        ok: false,
        reason: 'unknown_key',
      });
      expect(verify(token(), [{ ...KEY.jwk, alg: 'RS512' }])).toEqual({
        ok: false,
        reason: 'unknown_key',
      });
      expect(verify(token(), [{ ...KEY.jwk, kty: 'EC' }])).toEqual({
        ok: false,
        reason: 'unknown_key',
      });
    });

    it('accepts a listed key that says nothing of alg or use', () => {
      const { alg: _alg, use: _use, ...plain } = KEY.jwk;
      expect(verify(token(), [plain]).ok).toBe(true);
    });

    it('refuses alg "none", even with no signature', () => {
      const input = `${b64({ alg: 'none', kid: 'key-1' })}.${token().split('.')[1]}`;
      expect(verify(`${input}.`)).toEqual({ ok: false, reason: 'algorithm' });
    });

    it('refuses HS256 signed with the public key as the secret (the algorithm confusion attack)', () => {
      const input = `${b64({ alg: 'HS256', kid: 'key-1' })}.${token().split('.')[1]}`;
      const mac = createHmac('sha256', JSON.stringify(KEY.jwk)).update(input).digest('base64url');
      expect(verify(`${input}.${mac}`)).toEqual({ ok: false, reason: 'algorithm' });
    });

    it('a key that cannot be read is a refusal, not a crash', () => {
      expect(verify(token(), [{ kty: 'RSA', kid: 'key-1', n: 'AQAB', e: '' }])).toEqual({
        ok: false,
        reason: 'bad_signature',
      });
    });
  });

  describe('the token shape', () => {
    it.each([
      ['empty', ''],
      ['two parts', 'a.b'],
      ['four parts', 'a.b.c.d'],
      ['a header that is not JSON', `${Buffer.from('nope').toString('base64url')}.e30.sig`],
      ['a header that is a JSON list', `${b64([1])}.e30.sig`],
      ['claims that are not JSON', `${b64({ alg: 'RS256', kid: 'key-1' })}.bm9wZQ.sig`],
      ['claims that are JSON null', `${b64({ alg: 'RS256', kid: 'key-1' })}.${b64(null)}.sig`],
      ['characters outside base64url', `${b64({ alg: 'RS256' })}.e30.si+g`],
    ])('refuses %s', (_case, t) => {
      expect(verify(t)).toEqual({ ok: false, reason: 'malformed' });
    });

    it(`refuses a token longer than ${MAX_ID_TOKEN_LENGTH} characters before reading it`, () => {
      expect(verify(token({ pad: 'x'.repeat(MAX_ID_TOKEN_LENGTH) }))).toEqual({
        ok: false,
        reason: 'malformed',
      });
    });

    it('refuses a value that is not a string', () => {
      expect(verify(undefined as unknown as string)).toEqual({ ok: false, reason: 'malformed' });
    });
  });

  describe('keyIdOf: which key to fetch before verifying', () => {
    it("reads the header's kid", () => {
      expect(keyIdOf(token({}, { kid: 'key-7' }))).toBe('key-7');
    });

    it('is null for a token with no kid or no readable header', () => {
      expect(keyIdOf(token({}, { kid: undefined }))).toBeNull();
      expect(keyIdOf(token({}, { kid: 7 }))).toBeNull();
      expect(keyIdOf('garbage')).toBeNull();
      expect(keyIdOf(`${Buffer.from('{').toString('base64url')}.e30.x`)).toBeNull();
    });
  });
});
