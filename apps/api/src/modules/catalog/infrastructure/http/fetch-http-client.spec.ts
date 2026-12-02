import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AshbySource } from '../boards/ashby.js';
import { greenhouseSource } from '../boards/greenhouse.js';
import { leverEuSource, leverSource } from '../boards/lever.js';
import { WorkableSource } from '../boards/workable.js';
import {
  BOARD_ORIGINS,
  DEFAULT_USER_AGENT,
  FetchHttpClient,
  HttpStatusError,
} from './fetch-http-client.js';

// A real local HTTP server, not a fetch stub: the client's real fetch, headers, status handling,
// pacing and timeout are what is tested. Time is a fake clock whose sleep moves it forward, so the
// server records *when* (in fake ms) each request arrived and no test waits for real seconds.

interface Arrival {
  at: number;
  userAgent: string | undefined;
}

type Handler = (req: IncomingMessage, res: ServerResponse, count: number) => void;

const servers: Server[] = [];

async function serve(time: FakeTime, handler: Handler) {
  const arrivals: Arrival[] = [];
  const server = createServer((req, res) => {
    arrivals.push({ at: time.now(), userAgent: req.headers['user-agent'] });
    handler(req, res, arrivals.length);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  return { url: `${origin}/v1/boards/acme/jobs`, origin, arrivals };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

interface FakeTime {
  now(): number;
  advance(ms: number): void;
  clock: { now(): Date };
  sleep(ms: number): Promise<void>;
}

function fakeTime(): FakeTime {
  let t = 0;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
    clock: { now: () => new Date(t) },
    sleep: async (ms) => {
      t += ms;
    },
  };
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const ok: Handler = (_req, res) => json(res, 200, { jobs: [] });

describe('FetchHttpClient: polite pace per host', () => {
  it('a second call to the same host arrives one interval after the first', async () => {
    const time = fakeTime();
    const board = await serve(time, ok);
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 1000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);
    await client.getJson(board.url);

    expect(board.arrivals.map((a) => a.at)).toEqual([0, 1000]);
  });

  it('a call made after the interval has passed does not wait again', async () => {
    const time = fakeTime();
    const board = await serve(time, ok);
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 1000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);
    time.advance(1500);
    await client.getJson(board.url);

    expect(board.arrivals.map((a) => a.at)).toEqual([0, 1500]);
  });

  it('two different hosts do not wait for each other', async () => {
    const time = fakeTime();
    const first = await serve(time, ok);
    const second = await serve(time, ok);
    const client = new FetchHttpClient({
      allowedOrigins: [first.origin, second.origin],
      minIntervalMs: 1000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(first.url);
    await client.getJson(second.url);

    expect([...first.arrivals, ...second.arrivals].map((a) => a.at)).toEqual([0, 0]);
  });

  it('a slower pace set for one host applies to that host only', async () => {
    const time = fakeTime();
    const slow = await serve(time, ok);
    const client = new FetchHttpClient({
      allowedOrigins: [slow.origin],
      minIntervalMs: 100,
      minIntervalMsByHost: { [new URL(slow.url).host]: 2000 },
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(slow.url);
    await client.getJson(slow.url);

    expect(slow.arrivals.map((a) => a.at)).toEqual([0, 2000]);
  });

  it('calls made at the same moment still queue one interval apart (real clock)', async () => {
    const arrivals: number[] = [];
    const server = createServer((_req, res) => {
      arrivals.push(performance.now());
      json(res, 200, []);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const client = new FetchHttpClient({
      allowedOrigins: [new URL(url).origin],
      minIntervalMs: 100,
    });
    const start = performance.now();

    await Promise.all([client.getJson(url), client.getJson(url), client.getJson(url)]);

    // Only a lower bound: a slow machine can make a request later, never earlier. Without the
    // queue all three would arrive within a few ms of start.
    expect(arrivals).toHaveLength(3);
    arrivals.sort((x, y) => x - y);
    arrivals.forEach((at, i) => expect(at).toBeGreaterThanOrEqual(start + i * 100 - 5));
  });
});

describe('FetchHttpClient: an honest request', () => {
  it('sends the Jobfily user agent and returns the parsed JSON', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => json(res, 200, { jobs: [{ id: 1 }] }));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    expect(await client.getJson(board.url)).toEqual({ jobs: [{ id: 1 }] });
    expect(DEFAULT_USER_AGENT).toBe('Jobfily/0.1 (+https://jobfily.com)');
    expect(board.arrivals[0]!.userAgent).toBe(DEFAULT_USER_AGENT);
  });

  it('a 200 that is not JSON is an error, not an empty board', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html>maintenance</html>');
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(/not JSON/);
  });
});

describe('FetchHttpClient: retries', () => {
  it('a 429 is retried after a backoff, and the 200 that follows is returned', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res, count) =>
      count === 1 ? json(res, 429, { error: 'slow down' }) : json(res, 200, { jobs: ['ok'] }),
    );
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      clock: time.clock,
      sleep: time.sleep,
    });

    expect(await client.getJson(board.url)).toEqual({ jobs: ['ok'] });
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 500]);
  });

  it('a 5xx that keeps failing is retried a limited number of times, the wait doubling, then thrown', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => json(res, 503, { error: 'down' }));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      maxRetries: 2,
      clock: time.clock,
      sleep: time.sleep,
    });

    const error = await client.getJson(board.url).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpStatusError);
    expect((error as HttpStatusError).status).toBe(503);
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 500, 1500]);
  });

  it('a retry still keeps the host pace', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res, count) =>
      count === 1 ? json(res, 502, {}) : json(res, 200, []),
    );
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 1000,
      backoffMs: 100,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);

    expect(board.arrivals.map((a) => a.at)).toEqual([0, 1000]);
  });

  it('a 404 is not retried: the board is gone, asking again is not polite', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) =>
      json(res, 404, { ok: false, error: 'Document not found' }),
    );
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    const error = await client.getJson(board.url).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpStatusError);
    expect((error as HttpStatusError).status).toBe(404);
    expect(board.arrivals).toHaveLength(1);
  });

  it('a 403 is not retried either', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => json(res, 403, {}));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toBeInstanceOf(HttpStatusError);
    expect(board.arrivals).toHaveLength(1);
  });

  it('the error names the status and the address, never the query string', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => json(res, 404, {}));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    const error = await client.getJson(`${board.url}?api_key=secret`).catch((e: unknown) => e);
    expect(String((error as Error).message)).toContain('404');
    expect(String((error as Error).message)).toContain('/v1/boards/acme/jobs');
    expect(String((error as Error).message)).not.toContain('secret');
  });
});

describe('FetchHttpClient: timeout', () => {
  it('a server that never answers fails the call after the timeout', async () => {
    const time = fakeTime();
    const board = await serve(time, () => {
      // never answers
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      timeoutMs: 100,
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(/timed out after 100 ms/);
    expect(board.arrivals).toHaveLength(1);
  });

  it('a body that stops halfway also times out, not only the headers', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"jobs": [');
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      timeoutMs: 100,
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(/timed out after 100 ms/);
  });
});

// Review finding 9. A board's answer is third-party: it must not send the worker to another host
// (a redirect to http://169.254.169.254/ would read the cloud's metadata), fill its memory (a 2 GB
// body), or be asked again sooner than it said (Retry-After). These hosts are local test servers.

describe('FetchHttpClient: only the job boards are asked', () => {
  it('by default only the four ATS APIs are allowed, and every adapter asks one of them', () => {
    const urls = [
      greenhouseSource.boardUrl('acme'),
      new AshbySource().boardUrl('acme'),
      leverSource.boardUrl('acme'),
      leverEuSource.boardUrl('acme'),
      new WorkableSource().boardUrl('acme'),
    ];
    expect(new Set(urls.map((url) => new URL(url).origin))).toEqual(new Set(BOARD_ORIGINS));
  });

  it('a host not on the list is refused before any request is made', async () => {
    const time = fakeTime();
    const board = await serve(time, ok);
    const client = new FetchHttpClient({ clock: time.clock, sleep: time.sleep });

    await expect(client.getJson(board.url)).rejects.toThrow(
      `not an allowed board host: ${board.origin}`,
    );
    expect(board.arrivals).toHaveLength(0);
  });
});

describe('FetchHttpClient: redirects', () => {
  const redirectTo =
    (location: string): Handler =>
    (_req, res) => {
      res.writeHead(302, { location });
      res.end();
    };

  it('a redirect to a host not on the list is refused, and that host is never asked', async () => {
    const time = fakeTime();
    const other = await serve(time, ok);
    const board = await serve(time, redirectTo(`${other.url}?key=secret`));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    const error = (await client.getJson(board.url).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe(`redirected to a host that is not allowed: ${other.origin}`);
    expect(other.arrivals).toHaveLength(0);
  });

  it('a redirect to another allowed host is followed, and that host is paced too', async () => {
    const time = fakeTime();
    const other = await serve(time, (_req, res) => json(res, 200, { jobs: ['moved'] }));
    const board = await serve(time, redirectTo(other.url));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin, other.origin],
      minIntervalMs: 1000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(other.url);
    expect(await client.getJson(board.url)).toEqual({ jobs: ['moved'] });
    expect(other.arrivals.map((a) => a.at)).toEqual([0, 1000]);
  });

  it('a redirect loop stops after three hops', async () => {
    const time = fakeTime();
    let self = '';
    const board = await serve(time, (req, res, count) =>
      redirectTo(`${self}?hop=${count}`)(req, res, count),
    );
    self = board.url;
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(`more than 3 redirects: ${board.url}`);
    expect(board.arrivals).toHaveLength(4);
  });
});

describe('FetchHttpClient: the size of an answer', () => {
  it('a body that never ends is cut off at the byte cap, not read until memory runs out', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('[');
      // 4 KB a tick, so the cap is passed within a few ticks even on a slow runner.
      const chunk = '"0123456789",'.repeat(320);
      const timer = setInterval(() => res.write(chunk), 1);
      res.on('close', () => clearInterval(timer));
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      maxBodyBytes: 10_000,
      timeoutMs: 2000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(
      `answer is larger than 10000 bytes: ${board.url}`,
    );
  });

  it('a declared length over the cap is refused before the body is read', async () => {
    const time = fakeTime();
    const board = await serve(time, (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': '10001' });
      res.write('[');
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      maxBodyBytes: 10_000,
      timeoutMs: 2000,
      clock: time.clock,
      sleep: time.sleep,
    });

    await expect(client.getJson(board.url)).rejects.toThrow(
      `answer is larger than 10000 bytes: ${board.url}`,
    );
  });

  it('a body of exactly the cap is read, and a character split across two writes is whole', async () => {
    const time = fakeTime();
    const body = Buffer.from(JSON.stringify({ title: 'Développeur'.padEnd(9970, '.') }));
    const board = await serve(time, (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const middle = body.indexOf(Buffer.from('é')) + 1; // between the two bytes of "é"
      res.write(body.subarray(0, middle));
      setTimeout(() => res.end(body.subarray(middle)), 5);
    });
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      maxBodyBytes: body.length,
      clock: time.clock,
      sleep: time.sleep,
    });

    const answer = (await client.getJson(board.url)) as { title: string };
    expect(answer.title.startsWith('Développeur.')).toBe(true);
  });

  it('by default the cap is far above the largest real board (38.8 MB, Greenhouse anduril, 2026-11-28)', () => {
    expect(new FetchHttpClient().maxBodyBytes).toBeGreaterThanOrEqual(4 * 38_805_599);
  });
});

describe('FetchHttpClient: Retry-After', () => {
  const tooMany =
    (retryAfter: string): Handler =>
    (_req, res, count) => {
      if (count > 1) return json(res, 200, { jobs: ['ok'] });
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': retryAfter });
      res.end('{}');
    };

  it('a 429 with Retry-After in seconds is asked again no sooner than it said', async () => {
    const time = fakeTime();
    const board = await serve(time, tooMany('3'));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      clock: time.clock,
      sleep: time.sleep,
    });

    expect(await client.getJson(board.url)).toEqual({ jobs: ['ok'] });
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 3000]);
  });

  it('a Retry-After given as a date is read against the clock', async () => {
    const time = fakeTime(); // the clock starts at 1970-01-01T00:00:00Z
    const board = await serve(time, tooMany('Thu, 01 Jan 1970 00:00:04 GMT'));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 4000]);
  });

  it('a Retry-After shorter than the backoff still waits the backoff', async () => {
    const time = fakeTime();
    const board = await serve(time, tooMany('0'));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 500]);
  });

  it('a Retry-After it cannot read falls back to the backoff', async () => {
    const time = fakeTime();
    const board = await serve(time, tooMany('soon'));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      minIntervalMs: 0,
      backoffMs: 500,
      clock: time.clock,
      sleep: time.sleep,
    });

    await client.getJson(board.url);
    expect(board.arrivals.map((a) => a.at)).toEqual([0, 500]);
  });

  it('a Retry-After longer than the bound is not waited for: the 429 is the answer', async () => {
    const time = fakeTime();
    const board = await serve(time, tooMany('3600'));
    const client = new FetchHttpClient({
      allowedOrigins: [board.origin],
      maxRetryAfterMs: 60_000,
      clock: time.clock,
      sleep: time.sleep,
    });

    const error = await client.getJson(board.url).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpStatusError);
    expect((error as HttpStatusError).status).toBe(429);
    expect(board.arrivals).toHaveLength(1);
    expect(time.now()).toBeLessThan(60_000);
  });
});
