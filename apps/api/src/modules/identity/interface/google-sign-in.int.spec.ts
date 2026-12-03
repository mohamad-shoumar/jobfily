import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { startFakeOidcServer, type FakeOidcServer } from '../../../testing/fake-oidc-server.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { GOOGLE_ENDPOINTS, type GoogleEndpoints } from '../infrastructure/google-oidc-provider.js';
import { IdentityHttpClient } from '../infrastructure/identity-http-client.js';

// "Continue with Google" through the real NestJS app on real Postgres. Google is the outside service:
// a local OpenID Connect server started here, with its own keys, stands in for it. No test reaches
// Google.
const APP = 'http://127.0.0.1:5173';
const CALLBACK = `${APP}/api/auth/google/callback`;
const STATE_COOKIE =
  /^jobfily_google_state=([A-Za-z0-9_-]{43}); Path=\/; Max-Age=600; HttpOnly; SameSite=Lax$/;

describe('Google sign-in over HTTP against a local OpenID Connect server (ADR 009)', () => {
  let t: TestDatabase;
  let fake: FakeOidcServer;
  let app: INestApplication;
  let mail: MemoryMail;
  let endpoints: GoogleEndpoints;

  const startApi = async (google: GoogleEndpoints) => {
    const api = await createApi(
      {
        DATABASE_URL: t.url,
        NODE_ENV: 'test',
        PUBLIC_BASE_URL: APP,
        GOOGLE_CLIENT_ID: fake.clientId,
        GOOGLE_CLIENT_SECRET: fake.clientSecret,
      },
      { identity: { mailSender: mail, google } },
    );
    await api.init();
    return api;
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    fake = await startFakeOidcServer();
    mail = new MemoryMail();
    endpoints = {
      authorization: `${fake.origin}/authorize`,
      token: `${fake.origin}/token`,
      jwks: `${fake.origin}/certs`,
      issuers: [fake.issuer],
      allowedOrigins: [fake.origin],
    };
    app = await startApi(endpoints);
  });
  afterAll(async () => {
    await app?.close();
    await fake?.close();
    await t?.destroy();
  });
  beforeEach(() => {
    fake.person = { sub: '110000000000000000001', email: 'ada@example.com', emailVerified: true };
    fake.claimOverrides = {};
    fake.headerOverrides = {};
    fake.signWithStranger = false;
  });

  const http = (api = app) => request(api.getHttpServer());

  /** The browser's part: start, follow the provider's redirect back, and hand back what the callback needs. */
  async function authorize(api = app) {
    const start = await http(api).get('/auth/google/start').expect(302);
    const stateCookie = (start.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    const atProvider = await fetch(start.headers.location!, { redirect: 'manual' });
    const back = new URL(atProvider.headers.get('location')!);
    return {
      start,
      stateCookie,
      callback: `/auth/google/callback?${back.searchParams.toString()}`,
    };
  }

  /** Runs the whole flow; the session cookie, or null when the sign-in was refused. */
  async function signInWithGoogle(api = app): Promise<string | null> {
    const { stateCookie, callback } = await authorize(api);
    const res = await http(api).get(callback).set('Cookie', stateCookie).expect(302);
    const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
    const session = cookies.find(
      (c) => c.startsWith('jobfily_session=') && !c.includes('Max-Age=0'),
    );
    if (session) expect(res.headers.location).toBe(`${APP}/`);
    else expect(res.headers.location).toBe(`${APP}/?sign_in=failed`);
    return session ? session.split(';')[0]! : null;
  }

  it('GET /auth/options says Google sign-in is on', async () => {
    expect((await http().get('/auth/options').expect(200)).body).toEqual({ google: true });
  });

  it('start sends the browser to the provider with the code flow, PKCE S256, state and nonce', async () => {
    const res = await http().get('/auth/google/start').expect(302);
    const url = new URL(res.headers.location!);
    expect(`${url.origin}${url.pathname}`).toBe(`${fake.origin}/authorize`);
    expect(url.searchParams.get('client_id')).toBe(fake.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(CALLBACK);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toMatch(STATE_COOKIE);
    expect(STATE_COOKIE.exec(cookie!)![1]).toBe(url.searchParams.get('state'));
  });

  it('signs in: the code is traded server-side, the ID token verified, a session made', async () => {
    const session = await signInWithGoogle();
    expect(session).toMatch(/^jobfily_session=[A-Za-z0-9_-]{43}$/);
    expect((await http().get('/me').set('Cookie', session!).expect(200)).body).toEqual({
      email: 'ada@example.com',
    });
  });

  it('the callback clears the state cookie whatever happens', async () => {
    const { stateCookie, callback } = await authorize();
    const res = await http().get(callback).set('Cookie', stateCookie).expect(302);
    expect(res.headers['set-cookie']).toContain(
      'jobfily_google_state=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
    );
  });

  it('the same Google account signs in to the same user, and a verified Google email joins the email account', async () => {
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .send({ email: 'grace@example.com' })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace('#token=', '');
    await http().post('/auth/email/verify').set('Origin', APP).send({ token }).expect(200);

    fake.person = { sub: '110000000000000000002', email: 'Grace@Example.com', emailVerified: true };
    const first = await signInWithGoogle();
    const second = await signInWithGoogle();
    expect((await http().get('/me').set('Cookie', first!).expect(200)).body.email).toBe(
      'grace@example.com',
    );
    expect((await http().get('/me').set('Cookie', second!).expect(200)).body.email).toBe(
      'grace@example.com',
    );
    const users = await t.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', 'grace@example.com')
      .execute();
    expect(users).toHaveLength(1);
    const identities = await t.db
      .selectFrom('user_identities')
      .select(['provider', 'subject'])
      .where('user_id', '=', users[0]!.id)
      .orderBy('provider')
      .execute();
    expect(identities).toEqual([
      { provider: 'email', subject: 'grace@example.com' },
      { provider: 'google', subject: '110000000000000000002' },
    ]);
  });

  describe('refusals: every one redirects to the app with sign_in=failed and makes no session', () => {
    it('a callback without the state cookie (another browser: login CSRF) never reaches the token endpoint', async () => {
      const { callback } = await authorize();
      const before = fake.hits.token;
      const res = await http().get(callback).expect(302);
      expect(res.headers.location).toBe(`${APP}/?sign_in=failed`);
      expect(fake.hits.token).toBe(before);
    });

    it("a callback with another sign-in's state cookie is refused", async () => {
      const mine = await authorize();
      const theirs = await authorize();
      const res = await http().get(mine.callback).set('Cookie', theirs.stateCookie).expect(302);
      expect(res.headers.location).toBe(`${APP}/?sign_in=failed`);
    });

    it('the same callback twice: the second is refused (the attempt is used once)', async () => {
      const { stateCookie, callback } = await authorize();
      const first = await http().get(callback).set('Cookie', stateCookie).expect(302);
      expect(first.headers.location).toBe(`${APP}/`);
      const again = await http().get(callback).set('Cookie', stateCookie).expect(302);
      expect(again.headers.location).toBe(`${APP}/?sign_in=failed`);
    });

    it.each([
      ['an audience that is another client', { aud: 'another-client', azp: 'another-client' }],
      ['an issuer that is not the provider', { iss: 'https://evil.example' }],
      ['an expired token', { exp: Math.floor(Date.now() / 1000) - 3600 }],
      ['the nonce of another sign-in', { nonce: 'not-ours' }],
    ])('an ID token with %s', async (_case, claims) => {
      fake.claimOverrides = claims;
      expect(await signInWithGoogle()).toBeNull();
    });

    it('an ID token whose email is not verified', async () => {
      fake.person = { ...fake.person, emailVerified: false };
      expect(await signInWithGoogle()).toBeNull();
    });

    it('an ID token signed with a key the provider does not publish', async () => {
      fake.signWithStranger = true;
      expect(await signInWithGoogle()).toBeNull();
    });

    it('an ID token with alg "none" or HS256', async () => {
      fake.headerOverrides = { alg: 'none' };
      expect(await signInWithGoogle()).toBeNull();
      fake.headerOverrides = { alg: 'HS256' };
      expect(await signInWithGoogle()).toBeNull();
    });

    it('no user or session was made by any refusal above', async () => {
      const refusedSubjects = await t.db
        .selectFrom('user_identities')
        .select('subject')
        .where('provider', '=', 'google')
        .execute();
      expect(refusedSubjects.map((r) => r.subject).sort()).toEqual([
        '110000000000000000001',
        '110000000000000000002',
      ]);
    });
  });

  describe('signing keys', () => {
    it('are fetched once and cached across sign-ins', async () => {
      const api = await startApi(endpoints);
      try {
        const before = fake.hits.certs;
        expect(await signInWithGoogle(api)).not.toBeNull();
        expect(await signInWithGoogle(api)).not.toBeNull();
        expect(fake.hits.certs - before).toBe(1);
      } finally {
        await api.close();
      }
    });

    it('are fetched again when a token names a new key (key rotation)', async () => {
      const api = await startApi(endpoints);
      try {
        expect(await signInWithGoogle(api)).not.toBeNull();
        const before = fake.hits.certs;
        fake.rotateKey();
        expect(await signInWithGoogle(api)).not.toBeNull();
        expect(fake.hits.certs - before).toBe(1);
      } finally {
        await api.close();
      }
    });
  });

  describe("identity's HTTP client talks only to the provider's allow-listed hosts", () => {
    it('Google itself is allow-listed by default: its token and key hosts, nothing else', () => {
      expect(GOOGLE_ENDPOINTS).toEqual({
        authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        jwks: 'https://www.googleapis.com/oauth2/v3/certs',
        issuers: ['https://accounts.google.com', 'accounts.google.com'],
        allowedOrigins: ['https://oauth2.googleapis.com', 'https://www.googleapis.com'],
      });
    });

    it('a token endpoint on a host that is not allow-listed is never asked, and the sign-in fails', async () => {
      const api = await startApi({
        ...endpoints,
        allowedOrigins: ['https://oauth2.googleapis.com'],
      });
      try {
        const before = fake.hits.token;
        expect(await signInWithGoogle(api)).toBeNull();
        expect(fake.hits.token).toBe(before);
      } finally {
        await api.close();
      }
    });

    it('refuses a redirect instead of following it', async () => {
      const client = new IdentityHttpClient({ allowedOrigins: [fake.origin] });
      const start = await http().get('/auth/google/start').expect(302);
      await expect(client.getJson(start.headers.location!)).rejects.toThrow(/redirect/);
    });

    it('refuses an answer larger than its cap', async () => {
      const client = new IdentityHttpClient({ allowedOrigins: [fake.origin], maxBodyBytes: 100 });
      await expect(client.getJson(`${fake.origin}/certs`)).rejects.toThrow(/larger than 100 bytes/);
    });

    it('refuses a host that is not allow-listed before any request', async () => {
      const client = new IdentityHttpClient({ allowedOrigins: ['https://www.googleapis.com'] });
      const before = fake.hits.certs;
      await expect(client.getJson(`${fake.origin}/certs`)).rejects.toThrow(/not an allowed host/);
      expect(fake.hits.certs).toBe(before);
    });
  });

  it('with Google sign-in off, its routes are not found', async () => {
    const off = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP },
      { identity: { mailSender: mail } },
    );
    await off.init();
    try {
      await request(off.getHttpServer()).get('/auth/google/start').expect(404);
      await request(off.getHttpServer()).get('/auth/google/callback').expect(404);
    } finally {
      await off.close();
    }
  });
});
