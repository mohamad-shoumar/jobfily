import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { RecordedMetadataFetcher } from '../../../testing/mcp-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

const APP = 'https://jobfily.example';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

// GET /oauth/authorize through the real app and Postgres, behind one proxy (TRUST_PROXY_HOPS=1), as
// in production. The clients' web sites are the one stand-in: recorded documents, and every fetch
// counted, so a refused request is seen to fetch nothing.
describe('GET /oauth/authorize is limited per client IP (ADR 014)', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  const fetcher = new RecordedMetadataFetcher();

  beforeAll(async () => {
    t = await createTestDatabase();
    app = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1' },
      { mcp: { metadataFetcher: fetcher } },
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  const authorize = (clientId: string, ip: string) =>
    request(app.getHttpServer())
      .get('/oauth/authorize')
      .set('X-Forwarded-For', ip)
      .query({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: CLAUDE_CALLBACK,
        code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        code_challenge_method: 'S256',
        state: 'st',
        resource: `${APP}/api/mcp`,
      });

  const requestsKept = async () =>
    (await t.db.selectFrom('mcp_authorization_requests').select('id_hash').execute()).length;

  it('20 requests a minute from one IP go on; the 21st is 429 with Retry-After, and fetches and keeps nothing', async () => {
    const ip = '203.0.113.20';
    // The limit is a fixed minute: start early in one, so all 22 requests fall in the same window.
    const second = new Date().getUTCSeconds();
    if (second > 40) await new Promise((r) => setTimeout(r, (61 - second) * 1000));
    // A new metadata document URL each time: each costs one outbound fetch (here: unreachable).
    for (let i = 0; i < 20; i++) {
      const res = await authorize(`https://tool${i}.example/client.json`, ip);
      expect(res.status, `request ${i + 1}`).toBe(302);
      expect(res.headers.location).toBe(`${APP}/oauth/consent?error=client`);
    }
    expect(fetcher.fetched).toHaveLength(20);

    const kept = await requestsKept();
    for (const clientId of ['https://tool20.example/client.json', CLAUDE]) {
      const limited = await authorize(clientId, ip);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual({ error: 'rate_limited' });
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(limited.headers['retry-after'])).toBeLessThanOrEqual(60);
      expect(limited.headers.location).toBeUndefined();
    }
    expect(fetcher.fetched).toHaveLength(20);
    expect(await requestsKept()).toBe(kept);
  });

  it("another client IP has its own count: a real assistant's connect still reaches the consent page", async () => {
    const res = await authorize(CLAUDE, '203.0.113.21');
    expect(res.status).toBe(302);
    expect(new URL(res.headers.location as string).pathname).toBe('/oauth/consent');
    expect(new URL(res.headers.location as string).searchParams.get('request')).toMatch(/^jfq_/);
  });

  it('counts by the hash of the IP, never the IP', async () => {
    const rows = await t.db
      .selectFrom('mcp_rate_limits')
      .select(['scope', 'key_hash', 'hits'])
      .where('scope', '=', 'authorize')
      .execute();
    expect(rows.map((r) => r.key_hash.length)).toEqual([32, 32]);
    expect(rows.map((r) => r.hits).sort((a, b) => a - b)).toEqual([1, 22]);
    expect(JSON.stringify(rows)).not.toContain('203.0.113');
  });

  it('an IPv6 client is one client however many addresses of its /64 it uses, for sign-in links and registrations too', async () => {
    const ip = (i: number) => `2001:db8:1:2::${i.toString(16)}`;
    const ask = (i: number) =>
      request(app.getHttpServer())
        .post('/auth/email/start')
        .set('Origin', APP)
        .set('X-Forwarded-For', ip(i))
        .send({ email: `ada${i}@example.com` });
    const register = (i: number) =>
      request(app.getHttpServer())
        .post('/oauth/register')
        .set('X-Forwarded-For', ip(i))
        .send({ client_name: 'Tool', redirect_uris: ['https://tool.example/cb'] });
    const statuses = async (n: number, send: (i: number) => Promise<{ status: number }>) => {
      const seen = [];
      for (let i = 1; i <= n; i++) seen.push((await send(i)).status);
      return seen;
    };
    // Twice each limit, so a window that turns halfway still refuses some.
    expect(await statuses(61, async (i) => ask(i))).toContain(429);
    expect(await statuses(41, async (i) => register(i))).toContain(429);
    expect(await statuses(41, async (i) => authorize(CLAUDE, ip(i)))).toContain(429);
  });
});
