import { type LookupAddress, lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { ClientMetadataFetcher, FetchedDocument } from '../application/ports/mcp-clients.js';

/**
 * Addresses a metadata document is never fetched from: private, loopback, link-local, shared,
 * multicast, reserved and documentation ranges, and IPv6 forms that wrap an IPv4 address. A client_id
 * is a URL anyone may send, so without this the server could be made to call inside its own network.
 */
const BLOCKED_V4 = new BlockList();
const BLOCKED_V6 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  BLOCKED_V4.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  BLOCKED_V6.addSubnet(net, prefix, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !BLOCKED_V4.check(ip, 'ipv4');
  if (family === 0) return false;
  // An IPv4 address written as IPv6 (::ffff:a.b.c.d) is never needed: refused outright. (The two
  // lists are kept apart because a BlockList checks IPv4 addresses against its IPv6 rules too.)
  if (/^::ffff:/i.test(ip)) return false;
  return !BLOCKED_V6.check(ip, 'ipv6');
}

/** Seconds a response may be kept, from Cache-Control: none for no-store or no-cache. */
export function maxAgeOf(cacheControl: string | undefined): number | null {
  if (!cacheControl) return null;
  if (/(^|,)\s*no-(store|cache)\b/i.test(cacheControl)) return 0;
  const match = /(^|,)\s*max-age=(\d+)/i.exec(cacheControl);
  return match ? Number(match[2]) : null;
}

const NOT_PUBLIC = 'not a public address';

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup for the request itself, so the address checked is the address connected to: a name
 * that resolves to any address inside the network is refused (no rebinding between check and use).
 */
function publicLookup(hostname: string, options: { all?: boolean }, callback: LookupCallback) {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address)))
      return callback(Object.assign(new Error(NOT_PUBLIC), { code: 'ENOTPUBLIC' }), []);
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0]!.address, addresses[0]!.family);
  });
}

/**
 * Reads client ID metadata documents over https only, on the default port, from public addresses
 * only, following no redirect, within 5 seconds and 64 KB. An outside service: tests stand in for it
 * with the clients' recorded documents.
 */
export class HttpsMetadataFetcher implements ClientMetadataFetcher {
  constructor(
    private readonly limits: { timeoutMs: number; maxBytes: number } = {
      timeoutMs: 5_000,
      maxBytes: 64 * 1024,
    },
  ) {}

  async fetch(url: string): Promise<FetchedDocument> {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return { ok: false, reason: 'not a URL' };
    }
    if (target.protocol !== 'https:') return { ok: false, reason: 'not https' };
    if (target.port !== '') return { ok: false, reason: 'not the default port' };
    const literal = target.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) !== 0 && !isPublicAddress(literal)) return { ok: false, reason: NOT_PUBLIC };
    return this.get(target);
  }

  private get(target: URL): Promise<FetchedDocument> {
    const { timeoutMs, maxBytes } = this.limits;
    return new Promise((resolve) => {
      let settled = false;
      const done = (result: FetchedDocument) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        // Nothing more of a refused answer is read, whatever the server still sends.
        if (!result.ok) req.destroy();
        resolve(result);
      };
      const req = request(
        target,
        {
          method: 'GET',
          headers: { accept: 'application/json', 'user-agent': 'Jobfily-MCP/1 (client metadata)' },
          lookup: publicLookup as never,
        },
        (res) => {
          if (res.statusCode !== 200)
            return done({ ok: false, reason: `status ${res.statusCode}` });
          const declared = Number(res.headers['content-length'] ?? 0);
          if (declared > maxBytes) return done({ ok: false, reason: 'too large' });
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) return done({ ok: false, reason: 'too large' });
            chunks.push(chunk);
          });
          res.on('end', () => {
            try {
              const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              done({ ok: true, body, maxAgeSeconds: maxAgeOf(res.headers['cache-control']) });
            } catch {
              done({ ok: false, reason: 'not JSON' });
            }
          });
          res.on('error', () => done({ ok: false, reason: 'read failed' }));
        },
      );
      // For the whole answer: the request's own timeout only counts silence, so a slow drip resets it.
      const deadline = setTimeout(() => done({ ok: false, reason: 'timed out' }), timeoutMs);
      req.on('error', (error: NodeJS.ErrnoException) =>
        done({ ok: false, reason: error.code === 'ENOTPUBLIC' ? NOT_PUBLIC : 'unreachable' }),
      );
      req.end();
    });
  }
}
