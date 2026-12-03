import { describe, expect, it } from 'vitest';
import { clearCookie, cookieIn, setCookie, sessionCookieName } from './cookies.js';

describe('cookies', () => {
  describe('cookieIn: reading one cookie from the Cookie header', () => {
    it('finds the cookie by name among others', () => {
      expect(cookieIn('a=1; jobfily_session=abc; b=2', 'jobfily_session')).toBe('abc');
    });

    it('is undefined when the header or the cookie is missing', () => {
      expect(cookieIn(undefined, 'jobfily_session')).toBeUndefined();
      expect(cookieIn('a=1', 'jobfily_session')).toBeUndefined();
    });

    it('does not match a cookie whose name only ends with the name', () => {
      expect(cookieIn('xjobfily_session=evil', 'jobfily_session')).toBeUndefined();
    });

    it('takes the first when a name is sent twice (the most specific path comes first)', () => {
      expect(cookieIn('s=first; s=second', 's')).toBe('first');
    });

    it('keeps "=" inside the value and trims spaces around the pair', () => {
      expect(cookieIn('  s=a=b  ;t=1', 's')).toBe('a=b');
    });
  });

  describe('setCookie: the attributes every Jobfily cookie gets', () => {
    it('is httpOnly, SameSite=Lax, path /, with Max-Age, and Secure when asked', () => {
      expect(setCookie('s', 'v', { maxAgeSeconds: 60, secure: true })).toBe(
        's=v; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure',
      );
    });

    it('leaves Secure off for plain-http localhost development', () => {
      expect(setCookie('s', 'v', { maxAgeSeconds: 60, secure: false })).toBe(
        's=v; Path=/; Max-Age=60; HttpOnly; SameSite=Lax',
      );
    });

    it('rounds Max-Age down to whole seconds and never below 0', () => {
      expect(setCookie('s', 'v', { maxAgeSeconds: 59.9, secure: false })).toContain('Max-Age=59;');
      expect(setCookie('s', 'v', { maxAgeSeconds: -3, secure: false })).toContain('Max-Age=0;');
    });

    it('clearing a cookie sends it empty with Max-Age=0', () => {
      expect(clearCookie('s', { secure: true })).toBe(
        's=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure',
      );
    });
  });

  it('the session cookie takes the __Host- prefix when Secure (no Domain, path /, https only)', () => {
    expect(sessionCookieName(true)).toBe('__Host-jobfily_session');
    expect(sessionCookieName(false)).toBe('jobfily_session');
  });
});
