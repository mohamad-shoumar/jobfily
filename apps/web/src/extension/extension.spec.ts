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

/** An installed extension: it says hello, and gives `answer` to everything else. */
const installedWith = (answer: (message: unknown) => unknown) =>
  chromeWith(async (_id, message) =>
    (message as { type: string }).type === 'hello' ? { version: '0.1.0' } : answer(message),
  );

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
    installedWith((message) => ({
      connected: (message as { email?: string }).email === 'sam@example.com',
    }));
    expect(await isConnectedTo('sam@example.com')).toBe(true);
    expect(await isConnectedTo('alex@example.com')).toBe(false);
    installedWith(() => ({ error: 'failed' }));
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
    installedWith((message) => {
      const { jobId, email } = message as { jobId?: string; email?: string };
      return {
        result: jobId === '7' && email === 'sam@example.com' ? 'already_filling' : 'failed',
      };
    });
    expect(await startAutofill('7', 'sam@example.com')).toBe('already_filling');
  });

  it('hears news over one connection, and over a new one after Chrome stopped the extension', async () => {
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
    vi.stubGlobal('chrome', {
      runtime: { connect, sendMessage: async () => ({ version: '0.1.0' }) },
    });
    // News comes after a fill, so the page has found the extension by then.
    await findExtension();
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

describe('the store copy and a copy built from source', () => {
  // Chrome's shape of id: 32 letters from a to p.
  const STORE_ID = 'abcdefghijklmnopabcdefghijklmnop';

  /** The module as built with this store id, and a Chrome where only `installed` answer. */
  async function load(storeId: string, installed: string[]) {
    vi.stubEnv('VITE_EXTENSION_STORE_ID', storeId);
    vi.resetModules();
    const sent: [string, string][] = [];
    const connected: string[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (id: string, message: { type: string }) => {
          sent.push([id, message.type]);
          if (!installed.includes(id)) throw new Error('Receiving end does not exist.');
          return message.type === 'hello'
            ? { version: id === STORE_ID ? '1.0.0' : '0.1.0' }
            : { result: 'started' };
        },
        connect: (id: string) => {
          connected.push(id);
          return { onMessage: { addListener() {} }, onDisconnect: { addListener() {} } };
        },
      },
    });
    return { extension: await import('./extension'), sent, connected };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('prefers the store copy when both are installed, and sends it alone the fill and the news', async () => {
    const { extension, sent, connected } = await load(STORE_ID, [STORE_ID, EXTENSION_ID]);
    expect(await extension.findExtension()).toEqual({ version: '1.0.0' });
    expect(await extension.startAutofill('7', 'sam@example.com')).toBe('started');
    extension.onExtensionNews(() => {});
    expect(sent.filter(([, type]) => type === 'autofill')).toEqual([[STORE_ID, 'autofill']]);
    expect(connected).toEqual([STORE_ID]);
  });

  it('finds a copy built from source when the store copy is not installed', async () => {
    const { extension, sent, connected } = await load(STORE_ID, [EXTENSION_ID]);
    expect(await extension.findExtension()).toEqual({ version: '0.1.0' });
    expect(await extension.startAutofill('7', 'sam@example.com')).toBe('started');
    extension.onExtensionNews(() => {});
    expect(sent.filter(([, type]) => type === 'autofill')).toEqual([[EXTENSION_ID, 'autofill']]);
    expect(connected).toEqual([EXTENSION_ID]);
  });

  it('finds out which copy is there before a first request, as on the consent page', async () => {
    const { extension, sent } = await load(STORE_ID, [STORE_ID]);
    expect(await extension.finishConnecting('https://x.example/')).toBe('absent');
    expect(sent).toEqual([
      [STORE_ID, 'hello'],
      [EXTENSION_ID, 'hello'],
      [STORE_ID, 'finish_connecting'],
    ]);
  });

  it('asks nothing more, and connects to nothing, when neither copy is installed', async () => {
    const { extension, sent, connected } = await load(STORE_ID, []);
    expect(await extension.findExtension()).toBeNull();
    expect(await extension.startAutofill('7', 'sam@example.com')).toBe('no_answer');
    extension.onExtensionNews(() => {});
    expect(sent.every(([, type]) => type === 'hello')).toBe(true);
    expect(connected).toEqual([]);
  });

  it.each(['', 'not-an-extension-id'])(
    'talks only to the id built from source when the store id is %j',
    async (storeId) => {
      const { extension, sent } = await load(storeId, [EXTENSION_ID]);
      expect(await extension.findExtension()).toEqual({ version: '0.1.0' });
      expect(new Set(sent.map(([id]) => id))).toEqual(new Set([EXTENSION_ID]));
    },
  );
});
