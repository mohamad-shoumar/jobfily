import { type RequestListener, type RequestOptions, createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpsMetadataFetcher } from './https-metadata-fetcher.js';

// The fetcher only calls https on a public address. Here its requests go, as plain http, to a server
// of this test instead, so what a hostile server may send can be tried.
const wire = vi.hoisted(() => ({ port: 0 }));
vi.mock('node:https', () => ({
  request: (_url: URL, options: RequestOptions, onResponse: never) =>
    request(
      { ...options, lookup: undefined, host: '127.0.0.1', port: wire.port, path: '/' },
      onResponse,
    ),
}));

let stop: () => void = () => undefined;
afterEach(() => stop());

/** A server answering with `listener`; `closed` settles when the caller hangs up. */
async function serve(listener: RequestListener): Promise<{ closed: Promise<string> }> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  wire.port = (server.address() as AddressInfo).port;
  stop = () => {
    server.closeAllConnections();
    server.close();
  };
  return {
    closed: new Promise((resolve) =>
      server.on('connection', (socket) => socket.on('close', () => resolve('closed'))),
    ),
  };
}
const within = (ms: number) => new Promise<string>((r) => setTimeout(() => r('still open'), ms));
const URL_OF_IT = 'https://tool.example/client.json';

describe('a metadata document from a hostile server', () => {
  it('is given up when the whole answer takes too long, however steadily it drips', async () => {
    const { closed } = await serve((_req, res) => {
      res.writeHead(200);
      const drip = setInterval(() => res.write(' '), 20);
      res.on('close', () => clearInterval(drip));
    });
    const fetcher = new HttpsMetadataFetcher({ timeoutMs: 200, maxBytes: 64 * 1024 });
    const got = await Promise.race([fetcher.fetch(URL_OF_IT), within(1_500)]);
    expect(got).toEqual({ ok: false, reason: 'timed out' });
    expect(await Promise.race([closed, within(500)])).toBe('closed');
  });

  it('that answers an error is hung up on, not read to the end', async () => {
    const { closed } = await serve((_req, res) => {
      res.writeHead(404);
      const pour = setInterval(() => res.write('x'.repeat(1_000)), 20);
      res.on('close', () => clearInterval(pour));
    });
    const got = await new HttpsMetadataFetcher().fetch(URL_OF_IT);
    expect(got).toEqual({ ok: false, reason: 'status 404' });
    expect(await Promise.race([closed, within(1_000)])).toBe('closed');
  });

  it('is refused when it redirects: no redirect is followed', async () => {
    let asked = 0;
    await serve((_req, res) => {
      asked += 1;
      res.writeHead(302, { location: 'https://127.0.0.1/admin' }).end();
    });
    const got = await new HttpsMetadataFetcher().fetch(URL_OF_IT);
    expect(got).toEqual({ ok: false, reason: 'status 302' });
    expect(asked).toBe(1);
  });

  it('is refused over 64 KB, when the size is not declared too', async () => {
    const { closed } = await serve((_req, res) => {
      res.writeHead(200);
      res.write('x'.repeat(70 * 1024));
    });
    const got = await new HttpsMetadataFetcher().fetch(URL_OF_IT);
    expect(got).toEqual({ ok: false, reason: 'too large' });
    expect(await Promise.race([closed, within(1_000)])).toBe('closed');
  });
});
