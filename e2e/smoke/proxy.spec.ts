import { request as httpsRequest } from 'node:https';
import { expect, test } from '@playwright/test';
import { stack } from './stack.js';

/** What the echoing stand-in behind the second Caddy saw (e2e/smoke/echo-upstream.mjs). */
interface Echo {
  method: string;
  path: string;
  xForwardedFor: string | null;
  xForwardedProto: string | null;
  peer: string;
}

test.describe('what Caddy forwards to the api (the same Caddyfile, in front of an echoing stand-in)', () => {
  test('/api/* reaches the api without its prefix, query kept; the OAuth well-known paths reach it unchanged', async ({
    request,
  }) => {
    const { echoUrl } = stack();
    const seen = async (path: string) =>
      ((await (await request.get(`${echoUrl}${path}`)).json()) as Echo).path;
    expect(await seen('/api/health')).toBe('/health');
    expect(await seen('/api/oauth/authorize?client_id=a&state=b')).toBe(
      '/oauth/authorize?client_id=a&state=b',
    );
    expect(await seen('/.well-known/oauth-authorization-server')).toBe(
      '/.well-known/oauth-authorization-server',
    );
    expect(await seen('/.well-known/oauth-protected-resource/api/mcp')).toBe(
      '/.well-known/oauth-protected-resource/api/mcp',
    );
  });

  test('other paths stay with the web app, never the api', async ({ request }) => {
    const { echoUrl } = stack();
    for (const path of ['/apis', '/.well-known/security.txt', '/sign-in/email']) {
      const res = await request.get(`${echoUrl}${path}`);
      expect(res.headers()['content-type'], path).toContain('text/html');
    }
  });

  test('a client-sent X-Forwarded-For is replaced by the address Caddy was reached from', async ({
    request,
  }) => {
    const { echoUrl } = stack();
    const plain = (await (await request.get(`${echoUrl}/api/whoami`)).json()) as Echo;
    const spoofed = (await (
      await request.get(`${echoUrl}/api/whoami`, {
        headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.9' },
      })
    ).json()) as Echo;

    // One address, the same with or without the header: the one Caddy saw, never the client's claim.
    expect(plain.xForwardedFor).toMatch(/^[0-9a-f.:]+$/);
    expect(spoofed.xForwardedFor).toBe(plain.xForwardedFor);
    expect(spoofed.xForwardedFor).not.toContain('203.0.113.7');
    expect(spoofed.xForwardedProto).toBe('https');
  });

  test('/api/mcp answers are not held back: the first part arrives while the api is still writing the rest', async () => {
    const { echoUrl } = stack();
    // Once, a local run saw this connection end early ("aborted") with no cause found; a dropped
    // connection is tried once more and logged. A held-back answer is never retried: it fails on the
    // timing below.
    const parts = await timedPost(`${echoUrl}/api/mcp`).catch((error: unknown) => {
      console.warn(`streaming check: connection ended early (${String(error)}), trying once more`);
      return timedPost(`${echoUrl}/api/mcp`);
    });
    expect(parts.encoding, 'not compressed').toBeUndefined();
    const first = parts.chunks.find((p) => p.text.includes('first'))!;
    const second = parts.chunks.find((p) => p.text.includes('second'))!;
    // The stand-in waits one second between the two parts.
    expect(second.at - first.at).toBeGreaterThan(700);
  });
});

/**
 * POSTs with Node's https client on a new connection, noting when each part of the answer arrives.
 * The certificate is from Caddy's local CA, which this client is not told about.
 */
function timedPost(
  url: string,
): Promise<{ encoding: string | undefined; chunks: { at: number; text: string }[] }> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const chunks: { at: number; text: string }[] = [];
    const req = httpsRequest(
      url,
      {
        method: 'POST',
        agent: false,
        rejectUnauthorized: false,
        headers: { 'accept-encoding': 'gzip, zstd', 'content-type': 'application/json' },
      },
      (res) => {
        res.setEncoding('utf8');
        res.on('data', (text: string) => chunks.push({ at: Date.now() - started, text }));
        res.on('end', () => resolve({ encoding: res.headers['content-encoding'], chunks }));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end('{}');
  });
}
