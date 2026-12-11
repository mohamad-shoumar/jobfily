import { EXTENSION_ID } from '@jobfily/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findExtension, finishConnecting, startAutofill, startConnecting } from './extension';

// Chrome's messaging is the one stand-in; the real extension answers in e2e/tests/extension/.
const chromeWith = (sendMessage: (id: string, message: unknown) => Promise<unknown>) =>
  vi.stubGlobal('chrome', { runtime: { sendMessage } });

describe('talking to the extension', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('finds the extension, by its id, and whether it is connected', async () => {
    chromeWith(async (id, message) =>
      id === EXTENSION_ID && (message as { type: string }).type === 'hello'
        ? { version: '0.1.0', connected: true }
        : undefined,
    );
    expect(await findExtension()).toEqual({ version: '0.1.0', connected: true });
  });

  it('finds none in a browser without chrome.runtime, and none when only another extension is there', async () => {
    expect(await findExtension()).toBeNull();
    vi.stubGlobal('chrome', {});
    expect(await findExtension()).toBeNull();
    chromeWith(() => Promise.reject(new Error('Receiving end does not exist.')));
    expect(await findExtension()).toBeNull();
  });

  it('stops waiting for an extension that says nothing', async () => {
    vi.useFakeTimers();
    chromeWith(() => new Promise(() => {}));
    const found = findExtension();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await found).toBeNull();
  });

  it('takes an answer in another shape as no answer', async () => {
    chromeWith(async () => ({ error: 'failed' }));
    expect(await findExtension()).toBeNull();
    expect(await startConnecting()).toBeNull();
    expect(await finishConnecting('https://x.example/')).toBe('absent');
    expect(await startAutofill('7')).toBe('no_answer');
  });

  it('asks it to fill one job, and gives its answer', async () => {
    chromeWith(async (_id, message) =>
      (message as { jobId?: string }).jobId === '7'
        ? { result: 'already_filling' }
        : { result: 'failed' },
    );
    expect(await startAutofill('7')).toBe('already_filling');
  });
});
