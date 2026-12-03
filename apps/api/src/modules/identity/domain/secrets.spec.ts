import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isSessionToken,
  newEmailLink,
  newSecret,
  sha256,
  splitEmailLinkToken,
  verifierMatches,
} from './secrets.js';

const BASE64URL = /^[A-Za-z0-9_-]+$/;

describe('secrets: what goes in a cookie or a link, and what is stored', () => {
  it('a new secret is 32 random bytes as 43 base64url characters, different each time', () => {
    const a = newSecret();
    expect(a).toMatch(BASE64URL);
    expect(a).toHaveLength(43);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
    expect(newSecret()).not.toBe(a);
  });

  it('a secret can be asked for in another size', () => {
    expect(Buffer.from(newSecret(16), 'base64url')).toHaveLength(16);
  });

  it('sha256 is the 32-byte SHA-256 of the text, the only form a secret is stored in', () => {
    const hash = sha256('token');
    expect(hash).toHaveLength(32);
    expect(hash.equals(createHash('sha256').update('token').digest())).toBe(true);
  });

  it('a session token is 43 base64url characters; anything else is not looked up', () => {
    expect(isSessionToken(newSecret())).toBe(true);
    expect(isSessionToken(newSecret().slice(1))).toBe(false);
    expect(isSessionToken(`${newSecret()}A`)).toBe(false);
    expect(isSessionToken(`${newSecret().slice(1)}=`)).toBe(false);
    expect(isSessionToken('')).toBe(false);
    expect(isSessionToken(undefined)).toBe(false);
  });

  describe('email links: a selector to look up, a verifier compared in constant time', () => {
    it('the link token is "selector.verifier"; only the verifier hash is kept', () => {
      const link = newEmailLink();
      const [selector, verifier] = link.token.split('.');
      expect(link.selector).toBe(selector);
      expect(selector).toMatch(BASE64URL);
      expect(selector).toHaveLength(22);
      expect(verifier).toHaveLength(43);
      expect(link.verifierHash.equals(sha256(verifier!))).toBe(true);
      expect(link.token).not.toContain(link.verifierHash.toString('base64url'));
    });

    it('two links share nothing', () => {
      const a = newEmailLink();
      const b = newEmailLink();
      expect(a.selector).not.toBe(b.selector);
      expect(a.verifierHash.equals(b.verifierHash)).toBe(false);
    });

    it('splits a token it made back into selector and verifier', () => {
      const link = newEmailLink();
      expect(splitEmailLinkToken(link.token)).toEqual({
        selector: link.selector,
        verifier: link.token.split('.')[1],
      });
    });

    it.each([
      ['empty', ''],
      ['no dot', 'a'.repeat(66)],
      ['three parts', `${'a'.repeat(22)}.${'b'.repeat(43)}.c`],
      ['a short selector', `${'a'.repeat(21)}.${'b'.repeat(43)}`],
      ['a long selector', `${'a'.repeat(23)}.${'b'.repeat(43)}`],
      ['a short verifier', `${'a'.repeat(22)}.${'b'.repeat(42)}`],
      ['a long verifier', `${'a'.repeat(22)}.${'b'.repeat(44)}`],
      ['characters outside base64url in the selector', `${'a'.repeat(21)}+.${'b'.repeat(43)}`],
      ['characters outside base64url in the verifier', `${'a'.repeat(22)}.${'b'.repeat(42)}/`],
      ['not a string', 7],
    ])('refuses a token with %s', (_case, token) => {
      expect(splitEmailLinkToken(token)).toBeNull();
    });

    it('the verifier matches its stored hash and nothing else', () => {
      const link = newEmailLink();
      const verifier = link.token.split('.')[1]!;
      expect(verifierMatches(verifier, link.verifierHash)).toBe(true);
      expect(verifierMatches(newSecret(), link.verifierHash)).toBe(false);
    });

    it('a stored hash of the wrong length never matches (and does not throw)', () => {
      const link = newEmailLink();
      const verifier = link.token.split('.')[1]!;
      expect(verifierMatches(verifier, link.verifierHash.subarray(0, 31))).toBe(false);
    });
  });
});
