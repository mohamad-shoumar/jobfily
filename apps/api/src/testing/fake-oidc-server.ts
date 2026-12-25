import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A local OpenID Connect provider for tests, standing in for Google (an outside service) with its own
 * keys. It speaks the parts of Google's protocol Joblify uses: the authorization endpoint (the
 * browser step: it signs in a scripted person and redirects back with a code), the token endpoint
 * (checks the client, the redirect URI and the PKCE verifier, then answers with a signed ID token)
 * and the JWKS endpoint. Never Google itself: no test reaches the network.
 */
export interface FakeOidcServer {
  origin: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** The person the next authorization signs in, and any claims to change in their ID token. */
  person: { sub: string; email: string; emailVerified: boolean };
  claimOverrides: Record<string, unknown>;
  headerOverrides: Record<string, unknown>;
  /** Signs ID tokens with a key the JWKS does not list. */
  signWithStranger: boolean;
  hits: { authorize: number; token: number; certs: number };
  /** Replaces the signing key with a new one under a new kid, as Google does every few weeks. */
  rotateKey(): void;
  close(): Promise<void>;
}

interface Grant {
  nonce: string;
  challenge: string;
  redirectUri: string;
  person: FakeOidcServer['person'];
}

function newKey(kid: string): { kid: string; privateKey: KeyObject; jwk: Record<string, unknown> } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    privateKey,
    jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' },
  };
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

async function readBody(req: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
}

export async function startFakeOidcServer(): Promise<FakeOidcServer> {
  let key = newKey('key-1');
  let keyCount = 1;
  const stranger = newKey('key-1');
  const grants = new Map<string, Grant>();

  const fake: FakeOidcServer = {
    origin: '',
    issuer: '',
    clientId: 'test-client.apps.example.com',
    clientSecret: 'test-client-secret',
    person: { sub: '110000000000000000001', email: 'ada@example.com', emailVerified: true },
    claimOverrides: {},
    headerOverrides: {},
    signWithStranger: false,
    hits: { authorize: 0, token: 0, certs: 0 },
    rotateKey() {
      keyCount += 1;
      key = newKey(`key-${keyCount}`);
    },
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };

  function idToken(grant: Grant): string {
    const now = Math.floor(Date.now() / 1000);
    const signer = fake.signWithStranger ? stranger : key;
    const input = `${b64({ alg: 'RS256', kid: signer.kid, typ: 'JWT', ...fake.headerOverrides })}.${b64(
      {
        iss: fake.issuer,
        aud: fake.clientId,
        azp: fake.clientId,
        sub: grant.person.sub,
        email: grant.person.email,
        email_verified: grant.person.emailVerified,
        nonce: grant.nonce,
        iat: now,
        exp: now + 3600,
        ...fake.claimOverrides,
      },
    )}`;
    return `${input}.${sign('sha256', Buffer.from(input), signer.privateKey).toString('base64url')}`;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', fake.origin);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && url.pathname === '/authorize') {
      fake.hits.authorize++;
      const p = url.searchParams;
      if (
        p.get('client_id') !== fake.clientId ||
        p.get('response_type') !== 'code' ||
        p.get('code_challenge_method') !== 'S256' ||
        !p.get('scope')?.split(' ').includes('openid')
      )
        return json(400, { error: 'invalid_request' });
      const code = randomBytes(16).toString('hex');
      grants.set(code, {
        nonce: p.get('nonce') ?? '',
        challenge: p.get('code_challenge') ?? '',
        redirectUri: p.get('redirect_uri') ?? '',
        person: { ...fake.person },
      });
      const back = new URL(p.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', p.get('state') ?? '');
      res.writeHead(302, { location: back.toString() });
      res.end();
      return;
    }

    if (req.method === 'POST' && url.pathname === '/token') {
      fake.hits.token++;
      const form = new URLSearchParams(await readBody(req));
      const grant = grants.get(form.get('code') ?? '');
      grants.delete(form.get('code') ?? '');
      const verifier = form.get('code_verifier') ?? '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (
        !grant ||
        form.get('grant_type') !== 'authorization_code' ||
        form.get('client_id') !== fake.clientId ||
        form.get('client_secret') !== fake.clientSecret ||
        form.get('redirect_uri') !== grant.redirectUri ||
        challenge !== grant.challenge
      )
        return json(400, { error: 'invalid_grant' });
      return json(200, {
        access_token: 'unused',
        token_type: 'Bearer',
        expires_in: 3599,
        id_token: idToken(grant),
      });
    }

    if (req.method === 'GET' && url.pathname === '/certs') {
      fake.hits.certs++;
      return json(200, { keys: [key.jwk] }, { 'cache-control': 'public, max-age=3600' });
    }

    json(404, { error: 'not_found' });
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  fake.origin = `http://127.0.0.1:${port}`;
  fake.issuer = fake.origin;
  return fake;
}
