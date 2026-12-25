import { describe, expect, it } from 'vitest';
import { HttpsMetadataFetcher, isPublicAddress, maxAgeOf } from './https-metadata-fetcher.js';

describe('fetching a client ID metadata document without reaching inside our network (SSRF)', () => {
  it('a public address may be asked; private, loopback, link-local, shared, reserved and documentation ones may not', () => {
    for (const ip of [
      '160.79.104.10',
      '104.18.32.47',
      '8.8.8.8',
      '2606:4700::6810:84e5',
      '2a00:1450:4001:82b::200e',
    ])
      expect(isPublicAddress(ip), ip).toBe(true);
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '192.0.2.10',
      '198.51.100.7',
      '203.0.113.9',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::127.0.0.1',
      '::7f00:1',
      '::a9fe:a9fe',
      '64:ff9b::a00:1',
      '2001:db8::1',
      'ff02::1',
      'not-an-ip',
    ])
      expect(isPublicAddress(ip), ip).toBe(false);
  });

  it('only https on the default port: plain http, another port or an IP inside the network is refused before any request', async () => {
    const fetcher = new HttpsMetadataFetcher();
    for (const url of [
      'http://claude.ai/oauth/mcp-oauth-client-metadata',
      'https://claude.ai:8443/oauth/mcp-oauth-client-metadata',
      'https://127.0.0.1/client.json',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/client.json',
      'ftp://claude.ai/x',
      'not a url',
    ]) {
      const fetched = await fetcher.fetch(url);
      expect(fetched.ok, url).toBe(false);
    }
  });

  it('a name that resolves inside the network is refused when it is looked up', async () => {
    const fetched = await new HttpsMetadataFetcher().fetch('https://localhost/client.json');
    expect(fetched).toEqual({ ok: false, reason: 'not a public address' });
  });

  it("the document is kept for the server's max-age; no-store or no-cache means none", () => {
    expect(maxAgeOf('public, max-age=300')).toBe(300);
    expect(maxAgeOf('max-age=86400, must-revalidate')).toBe(86400);
    expect(maxAgeOf('no-store')).toBe(0);
    expect(maxAgeOf('no-cache, max-age=600')).toBe(0);
    expect(maxAgeOf(undefined)).toBeNull();
    expect(maxAgeOf('public')).toBeNull();
  });
});
