import { EXTENSION_ID } from '@jobfily/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findExtension,
  finishConnecting,
  isConnectedTo,
  onExtensionNews,
  startAutofill,
  startConnecting,
} from './extension';

// Chrome's messaging is the one stand-in; the real extension answers in e2e/tests/extension/.
const chromeWith = (sendMessage: (id: string, message: unknown) => Promise<unknown>) =>
  vi.stubGlobal('chrome', { runtime: { sendMessage } });

describe('talking to the extension', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('finds the extension, by its id', async () => {
    chromeWith(async (id, message) =>
      id === EXTENSION_ID && (message as { type: string }).type === 'hello'
        ? { version: '0.1.0' }
        : undefined,
    );
    expect(await findExtension()).toEqual({ version: '0.1.0' });
  });

  it('asks whether it is connected to the account signed in here, and knows when it cannot say', async () => {
    chromeWith(async (_id, message) => ({
      connected: (message as { email?: string }).email === 'sam@example.com',
    }));
    expect(await isConnectedTo('sam@example.com')).toBe(true);
    expect(await isConnectedTo('alex@example.com')).toBe(false);
    chromeWith(async () => ({ error: 'failed' }));
    expect(await isConnectedTo('sam@example.com')).toBeNull();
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
    expect(await startAutofill('7', 'sam@example.com')).toBe('no_answer');
  });

  it('asks it to fill one job for the account signed in here, and gives its answer', async () => {
    chromeWith(async (_id, message) => {
      const { jobId, email } = message as { jobId?: string; email?: string };
      return {
        result: jobId === '7' && email === 'sam@example.com' ? 'already_filling' : 'failed',
      };
    });
    expect(await startAutofill('7', 'sam@example.com')).toBe('already_filling');
  });

  it('hears news over one connection, and over a new one after Chrome stopped the extension', () => {
    const ports: { says: () => void; ends: () => void }[] = [];
    const connect = (id: string) => {
      expect(id).toBe(EXTENSION_ID);
      const port = { says: () => {}, ends: () => {} };
      ports.push(port);
      return {
        onMessage: { addListener: (heard: () => void) => (port.says = heard) },
        onDisconnect: { addListener: (ended: () => void) => (port.ends = ended) },
      };
    };
    vi.stubGlobal('chrome', { runtime: { connect } });
    const heard = vi.fn();
    onExtensionNews(heard);
    onExtensionNews(heard);
    expect(ports).toHaveLength(1);
    ports[0]!.says();
    expect(heard).toHaveBeenCalledTimes(1);
    ports[0]!.ends();
    onExtensionNews(heard);
    ports[1]!.says();
    expect(heard).toHaveBeenCalledTimes(2);
    ports[1]!.ends();
  });

  it('does without news in a browser where it cannot connect', () => {
    vi.stubGlobal('chrome', { runtime: {} });
    expect(() => onExtensionNews(() => {})).not.toThrow();
  });
});
