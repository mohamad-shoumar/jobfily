import { get } from 'node:https';
import { type APIResponse, expect, test } from '@playwright/test';
import { composeOk, stack } from './stack.js';

/** What deploy/Caddyfile sends on every response, the api's and the web app's alike. */
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy':
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
  'content-security-policy': CSP,
};

/** Each security header exactly once, with its one value, even where the api set its own copy. */
function expectSecurityHeaders(res: APIResponse): void {
  const all = res.headersArray().map((h) => ({ name: h.name.toLowerCase(), value: h.value }));
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(
      all.filter((h) => h.name === name),
      `${res.url()} ${name}`,
    ).toEqual([{ name, value }]);
  }
  expect(res.headers()['server'], `${res.url()} names no server`).toBeUndefined();
}

test.describe('Caddy in front of the app', () => {
  test('every kind of response carries the security headers once: pages, build files, api answers, errors from the api and from Caddy', async ({
    request,
  }) => {
    const { baseUrl } = stack();
    const index = await request.get(`${baseUrl}/`);
    const asset = /src="(\/assets\/[^"]+\.js)"/.exec(await index.text())![1]!;
    const responses = [
      index,
      await request.get(`${baseUrl}/sign-in/email`),
      await request.get(`${baseUrl}${asset}`),
      await request.get(`${baseUrl}/api/health`),
      await request.get(`${baseUrl}/api/no-such-route`),
      await request.get(`${baseUrl}/assets/no-such-file.js`),
      await request.get(`${baseUrl}/.well-known/oauth-authorization-server`),
      await request.post(`${baseUrl}/api/mcp`, { data: {} }),
    ];
    expect(responses.map((r) => r.status())).toEqual([200, 200, 200, 200, 404, 404, 200, 401]);
    // The policy as served: this origin only, no inline code or eval, never inside a frame.
    const served = index.headers()['content-security-policy']!;
    expect(served).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    expect(served).toContain("frame-ancestors 'none'");
    for (const res of responses) expectSecurityHeaders(res);
  });

  test('/api/health reaches the api through Caddy, and the api reaches its database', async ({
    request,
  }) => {
    const res = await request.get(`${stack().baseUrl}/api/health`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', database: 'up' });
  });

  test('both OAuth well-known documents are served at the origin, every URL in them on the public origin', async ({
    request,
  }) => {
    const { baseUrl } = stack();
    const as = await request.get(`${baseUrl}/.well-known/oauth-authorization-server`);
    expect(as.status()).toBe(200);
    const metadata = await as.json();
    expect(metadata.issuer).toBe(baseUrl);
    for (const key of [
      'authorization_endpoint',
      'token_endpoint',
      'registration_endpoint',
      'revocation_endpoint',
    ])
      expect(metadata[key], key).toMatch(new RegExp(`^${baseUrl}/api/oauth/`));

    const pr = await request.get(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
    expect(pr.status()).toBe(200);
    expect(await pr.json()).toMatchObject({
      resource: `${baseUrl}/api/mcp`,
      authorization_servers: [baseUrl],
    });
  });

  test('/api/mcp without a token is 401 with the bearer challenge that names the resource metadata (ADR 014)', async ({
    request,
  }) => {
    const { baseUrl } = stack();
    const res = await request.post(`${baseUrl}/api/mcp`, {
      data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    });
    expect(res.status()).toBe(401);
    expect(res.headers()['www-authenticate']).toBe(
      `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/api/mcp", scope="shortlist:read shortlist:write applications:read applications:write profile:read profile:write"`,
    );
  });

  test('client routes are the app; index.html is checked on every visit; hashed build files are kept for a year', async ({
    request,
  }) => {
    const { baseUrl } = stack();
    const index = await request.get(`${baseUrl}/index.html`);
    expect(index.headers()['cache-control']).toBe('no-cache');
    const html = await index.text();
    const asset = /src="(\/assets\/[^"]+\.js)"/.exec(html)![1]!;

    for (const route of ['/', '/sign-in/email', '/oauth/consent', '/some/client/route']) {
      const res = await request.get(`${baseUrl}${route}`);
      expect(res.status(), route).toBe(200);
      expect(res.headers()['content-type'], route).toContain('text/html');
      expect(res.headers()['cache-control'], route).toBe('no-cache');
      expect(await res.text(), route).toBe(html);
    }

    const js = await request.get(`${baseUrl}${asset}`, {
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(js.status()).toBe(200);
    expect(js.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(js.headers()['content-type']).toContain('javascript');
    expect(js.headers()['content-encoding'], 'compressed').toBe('gzip');
  });

  test('a build file that does not exist is a 404, never the app page cached for a year', async ({
    request,
  }) => {
    const res = await request.get(`${stack().baseUrl}/assets/index-missing.js`);
    expect(res.status()).toBe(404);
    expect(res.headers()['cache-control']).toBeUndefined();
    expect(await res.text()).not.toContain('<html');
  });

  test("Caddy's certificate for the site checks out against Caddy's own local CA (automatic HTTPS)", async () => {
    const s = stack();
    const ca = composeOk(s, [
      'exec',
      '-T',
      'caddy',
      'cat',
      '/data/caddy/pki/authorities/local/root.crt',
    ]);
    const status = await new Promise<number>((resolve, reject) => {
      get(`${s.baseUrl}/api/health`, { ca }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on('error', reject);
    });
    expect(status).toBe(200);
  });
});
