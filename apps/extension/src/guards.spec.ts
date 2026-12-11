import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/** Chrome, as far as the worker needs it to start, and what listens for messages from web pages. */
function chromeStandIn(origin: string) {
  type Heard = (message: unknown, sender: object, reply: (answer: unknown) => void) => unknown;
  let heard: Heard = () => undefined;
  const event = { addListener: () => undefined };
  const storage = {
    get: async () => ({}),
    setAccessLevel: async () => undefined,
    onChanged: event,
  };
  vi.stubGlobal('chrome', {
    runtime: {
      getManifest: () => ({
        version: '0.1.0',
        externally_connectable: { matches: [`${origin}/*`] },
      }),
      onMessageExternal: { addListener: (listener: Heard) => (heard = listener) },
      onConnectExternal: event,
      onMessage: event,
    },
    storage: { local: storage, session: storage },
    tabs: { onUpdated: event, onRemoved: event, onReplaced: event },
    alarms: { onAlarm: event },
    notifications: { onClicked: event, onButtonClicked: event },
  });
  return (from: string) =>
    new Promise((resolve) => {
      if (heard({ type: 'hello' }, { origin: from }, resolve) !== true) resolve('no answer');
    });
}

// A match pattern without a port, as a real address gives, lets every port of that host in.
it('only Jobfily’s own pages are answered, not another port of its address', async () => {
  const ask = chromeStandIn('https://jobfily.example');
  await import('./background');
  expect(await ask('https://jobfily.example')).toEqual({ version: '0.1.0', connected: false });
  expect(await ask('https://jobfily.example:8443')).toBe('no answer');
});
