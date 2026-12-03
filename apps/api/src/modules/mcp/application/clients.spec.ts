import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryMcp, RecordedMetadataFetcher } from '../../../testing/mcp-memory-ports.js';
import type { FetchedDocument } from './ports/mcp-clients.js';
import { RegisterClient, ResolveClient } from './clients.js';

const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const T0 = new Date('2026-12-03T12:00:00Z');
const DAY = 24 * 3600_000;

/** The recorded documents, served with the max-age a test sets (the real one is 300 s). */
class WithMaxAge extends RecordedMetadataFetcher {
  constructor(private readonly maxAge: number | null) {
    super();
  }
  override async fetch(url: string): Promise<FetchedDocument> {
    const fetched = await super.fetch(url);
    return fetched.ok ? { ...fetched, maxAgeSeconds: this.maxAge } : fetched;
  }
}

describe('which client a request names', () => {
  let db: MemoryMcp;
  let now: Date;
  const clock = { now: () => new Date(now) };

  beforeEach(() => {
    db = new MemoryMcp();
    now = T0;
  });

  it('says why a client is refused', async () => {
    const resolve = new ResolveClient(db, new RecordedMetadataFetcher(), clock);
    expect(await resolve.execute(undefined)).toEqual({
      ok: false,
      description: 'client_id is missing',
    });
    expect(await resolve.execute('some-client')).toEqual({
      ok: false,
      description: 'unknown client_id',
    });
    expect(await resolve.execute('jfm_0123456789abcdefghijkl')).toEqual({
      ok: false,
      description: 'unknown client_id',
    });
    expect(await resolve.execute('https://unreachable.example/client.json')).toEqual({
      ok: false,
      description: "the client's metadata document could not be read",
    });
  });

  it("refuses a document that is not its URL's, saying why", async () => {
    const wrong = new (class extends RecordedMetadataFetcher {
      override async fetch(): Promise<FetchedDocument> {
        return {
          ok: true,
          body: {
            client_id: 'https://evil.example/c.json',
            client_name: 'x',
            redirect_uris: ['https://evil.example/cb'],
          },
          maxAgeSeconds: 300,
        };
      }
    })();
    expect(await new ResolveClient(db, wrong, clock).execute(CLAUDE)).toEqual({
      ok: false,
      description: "the client's metadata document: client_id does not match the document URL",
    });
    expect(db.clients.size).toBe(0);
  });

  it('keeps a document at least 5 minutes and at most a day, whatever its server says; no max-age means 5 minutes', async () => {
    for (const [maxAge, kept] of [
      [0, 300],
      [null, 300],
      [600, 600],
      [7 * 86400, 86400],
    ] as const) {
      const store = new MemoryMcp();
      await new ResolveClient(store, new WithMaxAge(maxAge), clock).execute(CLAUDE);
      expect(store.clients.get(CLAUDE)!.refreshAfter, String(maxAge)).toEqual(
        new Date(T0.getTime() + kept * 1000),
      );
    }
  });

  it('a kept document is used until the second it is due, then read again', async () => {
    const fetcher = new RecordedMetadataFetcher();
    const resolve = new ResolveClient(db, fetcher, clock);
    await resolve.execute(CLAUDE);
    now = new Date(T0.getTime() + 299_999);
    await resolve.execute(CLAUDE);
    expect(fetcher.fetched).toHaveLength(1);
    now = new Date(T0.getTime() + 300_000);
    await resolve.execute(CLAUDE);
    expect(fetcher.fetched).toHaveLength(2);
  });

  it('a registered client is found by its id', async () => {
    const registered = await new RegisterClient(db, db, clock).execute({
      body: { redirect_uris: ['https://tool.example/cb'] },
      ip: '198.51.100.1',
    });
    const id = (registered as { client: { id: string } }).client.id;
    expect(
      await new ResolveClient(db, new RecordedMetadataFetcher(), clock).execute(id),
    ).toMatchObject({
      ok: true,
      client: { id, kind: 'registered' },
    });
  });

  it('registered clients no one connected are deleted once 30 days old, not a moment before', async () => {
    const register = new RegisterClient(db, db, clock);
    const body = { redirect_uris: ['https://tool.example/cb'] };
    const first = (await register.execute({ body, ip: '198.51.100.2' })) as {
      client: { id: string };
    };
    now = new Date(T0.getTime() + 30 * DAY);
    await register.execute({ body, ip: '198.51.100.3' });
    expect(db.clients.has(first.client.id)).toBe(true);
    now = new Date(T0.getTime() + 30 * DAY + 1);
    await register.execute({ body, ip: '198.51.100.4' });
    expect(db.clients.has(first.client.id)).toBe(false);
  });

  it('registrations are counted per IP under their own scope', async () => {
    await new RegisterClient(db, db, clock).execute({ body: {}, ip: '198.51.100.9' });
    expect([...db.hits.keys()][0]).toMatch(/^registration\|/);
  });

  it("reading a new metadata document deletes other documents' copies no one connected, a day past their refresh", async () => {
    const resolve = new ResolveClient(db, new RecordedMetadataFetcher(), clock);
    await db.saveDocument(
      'https://tool.example/old.json',
      { name: 'Old', uri: null, redirectUris: ['https://tool.example/cb'] },
      T0,
      T0,
    );
    await db.saveDocument(
      'https://tool.example/recent.json',
      { name: 'Recent', uri: null, redirectUris: ['https://tool.example/cb'] },
      new Date(T0.getTime() + DAY),
      T0,
    );
    now = new Date(T0.getTime() + DAY + 1);
    await resolve.execute(CLAUDE);
    expect(db.clients.has('https://tool.example/old.json')).toBe(false);
    expect(db.clients.has('https://tool.example/recent.json')).toBe(true);
    expect(db.clients.has(CLAUDE)).toBe(true);
  });
});
