import { afterEach, describe, expect, it, vi } from 'vitest';
import { chromeBrowser } from './browser';

/** Chrome with one tab: each call to put a script in it fails as given, then works. */
function chromeWith(tab: { status: string; url?: string } | null, ...failures: string[]) {
  const executeScript = vi.fn(async () => {
    const failure = failures.shift();
    if (failure !== undefined) throw new Error(failure);
  });
  const get = async () => {
    if (!tab) throw new Error('No tab with id: 7.');
    return tab;
  };
  vi.stubGlobal('chrome', { scripting: { executeScript }, tabs: { get } });
}

describe('putting the script in a tab’s page', () => {
  afterEach(() => vi.unstubAllGlobals());
  const url = 'https://jobs.example.com/apply';
  const removed = 'Frame with ID 0 was removed.';
  const refused = 'Cannot access contents of the page.';

  it('tries the page that came in its place, when the page moved on by itself meanwhile', async () => {
    chromeWith({ status: 'complete', url }, removed);
    expect(await chromeBrowser.inject(7)).toBe('in');
  });

  it.each([
    ['loading', { status: 'loading', url }],
    ['loading', null],
    ['broken', { status: 'complete', url }],
    // Chrome shows a page's address only where the extension is allowed.
    ['no_access', { status: 'complete' }],
  ] as const)('is %s when it never works: %o', async (put, tab) => {
    chromeWith(tab, ...Array.from({ length: 9 }, () => refused));
    expect(await chromeBrowser.inject(7)).toBe(put);
  });
});
