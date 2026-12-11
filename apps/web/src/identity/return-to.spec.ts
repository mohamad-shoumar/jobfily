import { describe, expect, it } from 'vitest';
import { peekReturnTo, RETURN_TO_KEY, saveReturnTo, takeReturnTo } from './return-to';

/** A Storage over a plain map, like the browser's localStorage. */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  };
}

const T0 = new Date('2026-12-03T10:00:00Z');
const later = (ms: number) => new Date(T0.getTime() + ms);
const CONSENT = `/oauth/consent?request=jfq_${'a'.repeat(43)}`;

describe('coming back to the consent page after signing in', () => {
  it('the consent page is remembered across the sign-in (an email link opens a new page) and given back once', () => {
    const storage = memoryStorage();
    saveReturnTo(storage, CONSENT, T0);
    expect(takeReturnTo(storage, later(60_000))).toBe(CONSENT);
    expect(takeReturnTo(storage, later(60_000))).toBeNull();
  });

  it('is forgotten after 10 minutes, as the request itself expires', () => {
    const storage = memoryStorage();
    saveReturnTo(storage, CONSENT, T0);
    expect(takeReturnTo(storage, later(10 * 60_000 + 1))).toBeNull();
    expect(storage.getItem(RETURN_TO_KEY)).toBeNull();
  });

  it('only a consent page or a signed-in page of this site is ever given back, never another address (open redirect)', () => {
    for (const path of [
      'https://evil.example/oauth/consent?request=x',
      '//evil.example/oauth/consent?request=x',
      '//evil.example/hidden',
      'https://evil.example/hidden',
      '/somewhere-else',
      '/hidden?next=https://evil.example',
      '/hidden/../..//evil.example',
      '/welcome?step=//evil.example',
      '/welcome?next=home',
      '/oauth/consent?error=client',
      '/oauth/consent?request=not-a-request',
    ]) {
      const storage = memoryStorage();
      storage.setItem(RETURN_TO_KEY, JSON.stringify({ path, at: T0.toISOString() }));
      expect(takeReturnTo(storage, later(1)), path).toBeNull();
      saveReturnTo(storage, path, T0);
      expect(storage.getItem(RETURN_TO_KEY), path).toBeNull();
    }
    const storage = memoryStorage();
    storage.setItem(RETURN_TO_KEY, 'not json');
    expect(takeReturnTo(storage, later(1))).toBeNull();
  });
});

describe('coming back to a signed-in page after signing in', () => {
  it('every page that needs a session is given back once', () => {
    for (const path of [
      '/tracker',
      '/hidden',
      '/account',
      '/profile',
      '/shortlist',
      '/welcome',
      '/welcome?step=home',
    ]) {
      const storage = memoryStorage();
      saveReturnTo(storage, path, T0);
      expect(takeReturnTo(storage, later(60_000))).toBe(path);
      expect(takeReturnTo(storage, later(60_000))).toBeNull();
    }
  });

  it('is remembered as long as an email link works (15 minutes), then forgotten', () => {
    const storage = memoryStorage();
    saveReturnTo(storage, '/hidden', T0);
    expect(takeReturnTo(storage, later(14 * 60_000))).toBe('/hidden');
    saveReturnTo(storage, '/hidden', T0);
    expect(takeReturnTo(storage, later(15 * 60_000 + 1))).toBeNull();
  });

  it('peeking says whether a page is waiting without using it up', () => {
    const storage = memoryStorage();
    expect(peekReturnTo(storage, T0)).toBeNull();
    saveReturnTo(storage, '/account', T0);
    expect(peekReturnTo(storage, later(1))).toBe('/account');
    expect(takeReturnTo(storage, later(2))).toBe('/account');
  });
});
