import { createHash } from 'node:crypto';
import { EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryMcp, RecordedMetadataFetcher } from '../../../testing/mcp-memory-ports.js';
import { sha256 } from '../domain/hash.js';
import { mcpEndpoints } from '../domain/resource.js';
import { ASSISTANT_SCOPES } from '../domain/scopes.js';
import { RegisterClient, ResolveClient } from './clients.js';
import { DisconnectConnection, ListConnections } from './connections.js';
import {
  AnswerConsent,
  AuthenticateBearer,
  CountConnectionRequest,
  GetConsent,
  IssueTokens,
  RevokeToken,
  StartAuthorization,
} from './oauth.js';

const APP = 'https://jobs.example.com';
const ENDPOINTS = mcpEndpoints(APP);
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const ADA = '6f1c1d2e-0000-4000-8000-00000000000a';
const GRACE = '6f1c1d2e-0000-4000-8000-00000000000b';

class Clock {
  constructor(public t = new Date('2026-12-03T12:00:00Z')) {}
  now() {
    return new Date(this.t);
  }
  pass(seconds: number) {
    this.t = new Date(this.t.getTime() + seconds * 1000);
  }
}

describe('the authorization server (OAuth 2.1 with PKCE, MCP authorization 2026-07-28)', () => {
  let db: MemoryMcp;
  let fetcher: RecordedMetadataFetcher;
  let clock: Clock;
  let resolve: ResolveClient;
  let start: StartAuthorization;
  let consent: GetConsent;
  let answer: AnswerConsent;
  let tokens: IssueTokens;
  let bearer: AuthenticateBearer;

  beforeEach(() => {
    db = new MemoryMcp();
    fetcher = new RecordedMetadataFetcher();
    clock = new Clock();
    resolve = new ResolveClient(db, fetcher, clock);
    start = new StartAuthorization(resolve, db, ENDPOINTS, clock);
    consent = new GetConsent(db, db, clock);
    answer = new AnswerConsent(db, ENDPOINTS.issuer, clock);
    tokens = new IssueTokens(db, clock);
    bearer = new AuthenticateBearer(db, ENDPOINTS.resource, clock);
  });

  const authorize = (over: Record<string, unknown> = {}, ip = '198.51.100.50') =>
    start.execute(
      {
        response_type: 'code',
        client_id: CLAUDE,
        redirect_uri: CLAUDE_CALLBACK,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        state: 'st-1',
        resource: ENDPOINTS.resource,
        ...over,
      },
      ip,
    );

  /** The consent request id in the consent page's address. */
  const requestOf = (url: string) => new URL(url).searchParams.get('request')!;

  /** Authorizes, approves as `userId`, and gives the code. */
  async function codeFor(userId = ADA, over: Record<string, unknown> = {}): Promise<string> {
    const started = await authorize(over);
    if (started.kind !== 'redirect') throw new Error(`no consent page: ${JSON.stringify(started)}`);
    const approved = await answer.approve(userId, requestOf(started.url));
    return new URL(approved!.redirectTo).searchParams.get('code')!;
  }

  const trade = (code: string, over: Record<string, unknown> = {}) =>
    tokens.execute({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      client_id: CLAUDE,
      redirect_uri: CLAUDE_CALLBACK,
      resource: ENDPOINTS.resource,
      ...over,
    });

  async function connect(userId = ADA) {
    const traded = await trade(await codeFor(userId));
    if (!traded.ok) throw new Error(JSON.stringify(traded));
    return traded.body;
  }

  const refresh = (refreshToken: string, over: Record<string, unknown> = {}) =>
    tokens.execute({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: CLAUDE,
      ...over,
    });

  describe('starting: GET /oauth/authorize', () => {
    it("reads Claude's metadata document, keeps the request (only its hash) and sends the browser to the consent page", async () => {
      const started = await authorize();
      expect(started.kind).toBe('redirect');
      const url = new URL((started as { url: string }).url);
      expect(`${url.origin}${url.pathname}`).toBe(`${APP}/oauth/consent`);
      const id = url.searchParams.get('request')!;
      expect(id).toMatch(/^jfq_[A-Za-z0-9_-]{43}$/);
      expect([...db.requests.keys()]).toEqual([sha256(id).toString('hex')]);
      expect(fetcher.fetched).toEqual([CLAUDE]);
      expect(db.clients.get(CLAUDE)?.name).toBe('Claude');
    });

    it('reads a metadata document again only after the 5 minutes its server allowed', async () => {
      await authorize();
      await authorize();
      expect(fetcher.fetched).toEqual([CLAUDE]);
      clock.pass(301);
      await authorize();
      expect(fetcher.fetched).toEqual([CLAUDE, CLAUDE]);
      expect(db.clients.get(CLAUDE)!.refreshAfter).toEqual(new Date(clock.t.getTime() + 300_000));
    });

    it('an unknown client, an unreachable document, or a redirect URI it did not register is shown to the user, never redirected', async () => {
      for (const over of [
        { client_id: 'jfm_0123456789abcdefghijkl' },
        { client_id: 'https://unreachable.example/client.json' },
        { client_id: undefined },
        { client_id: [CLAUDE, CLAUDE] },
        { redirect_uri: 'https://evil.example/cb' },
        { redirect_uri: undefined },
      ]) {
        const started = await authorize(over);
        expect(started.kind, JSON.stringify(over)).toBe('error_page');
        expect((started as { reason: string }).reason).toBe(
          'redirect_uri' in over ? 'redirect_uri' : 'client',
        );
      }
      expect(db.requests.size).toBe(0);
    });

    it('other errors go back to the client with its state and the issuer (RFC 9207)', async () => {
      const started = await authorize({ code_challenge_method: 'plain' });
      expect(started.kind).toBe('redirect');
      const url = new URL((started as { url: string }).url);
      expect(`${url.origin}${url.pathname}`).toBe(CLAUDE_CALLBACK);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        error: 'invalid_request',
        error_description: 'code_challenge_method must be S256',
        state: 'st-1',
        iss: APP,
      });
      expect(db.requests.size).toBe(0);
    });

    it('the 21st request from one IP in a minute is refused before anything is fetched or kept; another IP, or the next minute, goes on', async () => {
      const document = (i: number) => ({ client_id: `https://tool${i}.example/client.json` });
      for (let i = 0; i < 20; i++)
        expect((await authorize(document(i), '198.51.100.60')).kind).toBe('error_page');
      expect(fetcher.fetched).toHaveLength(20);
      clock.pass(15);
      expect(await authorize(document(20), '198.51.100.60')).toEqual({
        kind: 'rate_limited',
        retryAfterSeconds: 45,
      });
      expect(await authorize({}, '198.51.100.60')).toMatchObject({ kind: 'rate_limited' });
      expect(fetcher.fetched).toHaveLength(20);
      expect(db.requests.size).toBe(0);

      expect((await authorize({}, '198.51.100.61')).kind).toBe('redirect');
      clock.pass(60);
      expect((await authorize({}, '198.51.100.60')).kind).toBe('redirect');
    });

    it('counts by the hash of the IP, never the IP', async () => {
      await authorize({}, '198.51.100.62');
      const keys = [...db.hits.keys()];
      expect(keys).toHaveLength(1);
      expect(keys[0]).toContain(`authorize|${sha256('198.51.100.62').toString('hex')}|`);
      expect(keys[0]).not.toContain('198.51.100.62');
    });

    it('a request for a token to another resource goes back as invalid_target', async () => {
      const started = await authorize({ resource: 'https://other.example/mcp' });
      expect(new URL((started as { url: string }).url).searchParams.get('error')).toBe(
        'invalid_target',
      );
    });
  });

  describe('the consent page', () => {
    it('names the client, its verified domain, where the code goes, and what each scope allows', async () => {
      const started = await authorize({ scope: 'shortlist:read' });
      const view = await consent.execute(requestOf((started as { url: string }).url));
      expect(view).toEqual({
        client: {
          id: CLAUDE,
          kind: 'metadata_document',
          name: 'Claude',
          uri: 'https://claude.ai',
          domain: 'claude.ai',
        },
        redirectUri: CLAUDE_CALLBACK,
        redirectHost: 'claude.ai',
        loopbackOnly: false,
        scopes: [
          {
            scope: 'shortlist:read',
            description: 'Read your shortlist, your saved filters and the jobs on it',
          },
        ],
      });
    });

    it('warns when the code can only go to this computer (Claude Code)', async () => {
      const started = await authorize({
        client_id: CLAUDE_CODE,
        redirect_uri: 'http://localhost:3118/callback',
      });
      const view = await consent.execute(requestOf((started as { url: string }).url));
      expect(view?.loopbackOnly).toBe(true);
      expect(view?.redirectHost).toBe('localhost');
    });

    it('a registered client has no verified domain: the page says the name is its own', async () => {
      const registered = await new RegisterClient(db, db, clock).execute({
        body: { client_name: 'Some Tool', redirect_uris: ['https://tool.example/cb'] },
        ip: '198.51.100.7',
      });
      if (registered.kind !== 'registered') throw new Error('not registered');
      const started = await authorize({
        client_id: registered.client.id,
        redirect_uri: 'https://tool.example/cb',
      });
      const view = await consent.execute(requestOf((started as { url: string }).url));
      expect(view?.client).toEqual({
        id: registered.client.id,
        kind: 'registered',
        name: 'Some Tool',
        uri: null,
        domain: null,
      });
    });

    it('a request older than 10 minutes, or made up, is gone', async () => {
      const started = await authorize();
      clock.pass(601);
      expect(await consent.execute(requestOf((started as { url: string }).url))).toBeNull();
      expect(await consent.execute('jfq_made-up')).toBeNull();
    });
  });

  describe("the user's answer", () => {
    it('approving sends the code to the client with its state and the issuer; the request is used up', async () => {
      const started = await authorize();
      const id = requestOf((started as { url: string }).url);
      const approved = await answer.approve(ADA, id);
      const url = new URL(approved!.redirectTo);
      expect(`${url.origin}${url.pathname}`).toBe(CLAUDE_CALLBACK);
      expect(url.searchParams.get('code')).toMatch(/^jfc_[A-Za-z0-9_-]{43}$/);
      expect(url.searchParams.get('state')).toBe('st-1');
      expect(url.searchParams.get('iss')).toBe(APP);
      expect(await answer.approve(ADA, id)).toBeNull();
      expect(await answer.deny(id)).toBeNull();
    });

    it('denying sends access_denied, and no code exists', async () => {
      const started = await authorize();
      const denied = await answer.deny(requestOf((started as { url: string }).url));
      expect(Object.fromEntries(new URL(denied!.redirectTo).searchParams)).toEqual({
        error: 'access_denied',
        error_description: 'The user denied access',
        state: 'st-1',
        iss: APP,
      });
      expect(db.codes.size).toBe(0);
    });
  });

  describe('the token endpoint: authorization code', () => {
    it('trades a code for a short-lived access token and a refresh token, both opaque, only hashes kept', async () => {
      const traded = await trade(await codeFor());
      expect(traded).toEqual({
        ok: true,
        body: {
          access_token: expect.stringMatching(/^jfa_[A-Za-z0-9_-]{43}$/),
          refresh_token: expect.stringMatching(/^jfr_[A-Za-z0-9_-]{43}$/),
          token_type: 'Bearer',
          expires_in: 3600,
          scope: ASSISTANT_SCOPES.join(' '),
        },
      });
      const body = (traded as { body: { access_token: string } }).body;
      expect(db.tokens.has(sha256(body.access_token).toString('hex'))).toBe(true);
      expect(JSON.stringify([...db.tokens.keys()])).not.toContain(body.access_token);
    });

    it('refuses the wrong PKCE verifier, redirect URI, client or resource, and an expired code', async () => {
      const cases: [Record<string, unknown>, string][] = [
        [{ code_verifier: 'x'.repeat(43) }, 'invalid_grant'],
        [{ code_verifier: undefined }, 'invalid_grant'],
        [{ redirect_uri: 'https://claude.ai/other' }, 'invalid_grant'],
        [{ redirect_uri: undefined }, 'invalid_grant'],
        [{ client_id: CLAUDE_CODE }, 'invalid_grant'],
        [{ client_id: undefined }, 'invalid_request'],
        [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
      ];
      for (const [over, error] of cases) {
        const traded = await trade(await codeFor(), over);
        expect(traded, JSON.stringify(over)).toMatchObject({ ok: false, status: 400, error });
      }
      const code = await codeFor();
      clock.pass(61);
      expect(await trade(code)).toMatchObject({ ok: false, error: 'invalid_grant' });
    });

    it('a code used twice is refused, and the tokens the first use gave are revoked (OAuth 2.1 section 4.1.3)', async () => {
      const code = await codeFor();
      const first = await trade(code);
      expect(first.ok).toBe(true);
      const access = (first as { body: { access_token: string } }).body.access_token;
      expect((await bearer.execute(`Bearer ${access}`)).ok).toBe(true);
      expect(await trade(code)).toMatchObject({ ok: false, error: 'invalid_grant' });
      expect(await bearer.execute(`Bearer ${access}`)).toEqual({ ok: false, reason: 'revoked' });
    });

    it('refuses an unknown grant type, a made-up code, and a parameter sent twice', async () => {
      expect(await tokens.execute({ grant_type: 'password', client_id: CLAUDE })).toMatchObject({
        ok: false,
        error: 'unsupported_grant_type',
      });
      expect(await trade('jfc_made-up')).toMatchObject({ ok: false, error: 'invalid_grant' });
      const code = await codeFor();
      expect(await trade(code, { code: [code, code] })).toMatchObject({
        ok: false,
        error: 'invalid_request',
      });
    });
  });

  describe('the token endpoint: refresh tokens rotate, and a reused one revokes the connection', () => {
    it('a refresh gives a new pair; the old refresh token is used up', async () => {
      const first = await connect();
      const second = await refresh(first.refresh_token);
      expect(second).toMatchObject({ ok: true, body: { token_type: 'Bearer', expires_in: 3600 } });
      const pair = (second as { body: { access_token: string; refresh_token: string } }).body;
      expect(pair.refresh_token).not.toBe(first.refresh_token);
      expect((await bearer.execute(`Bearer ${pair.access_token}`)).ok).toBe(true);
    });

    it('the used one coming back revokes every token of the connection, the newest too', async () => {
      const first = await connect();
      const second = (await refresh(first.refresh_token)) as {
        body: { access_token: string; refresh_token: string };
      };
      expect(await refresh(first.refresh_token)).toMatchObject({
        ok: false,
        error: 'invalid_grant',
      });
      expect(await bearer.execute(`Bearer ${second.body.access_token}`)).toEqual({
        ok: false,
        reason: 'revoked',
      });
      expect(await refresh(second.body.refresh_token)).toMatchObject({
        ok: false,
        error: 'invalid_grant',
      });
      expect(db.grants[0]!.revokedReason).toBe('refresh_reuse');
    });

    it('refuses another client, an expired refresh token, another resource, or an access token in its place', async () => {
      const pair = await connect();
      expect(await refresh(pair.refresh_token, { client_id: CLAUDE_CODE })).toMatchObject({
        error: 'invalid_grant',
      });
      expect(
        await refresh(pair.refresh_token, { resource: 'https://other.example/mcp' }),
      ).toMatchObject({
        error: 'invalid_target',
      });
      expect(await refresh(pair.access_token)).toMatchObject({ error: 'invalid_grant' });
      clock.pass(30 * 24 * 3600);
      expect(await refresh(pair.refresh_token)).toMatchObject({ error: 'invalid_grant' });
    });

    it('a refresh asking for a scope the connection was not granted is invalid_scope', async () => {
      const started = await authorize({ scope: 'shortlist:read' });
      const approved = await answer.approve(ADA, requestOf((started as { url: string }).url));
      const traded = await trade(new URL(approved!.redirectTo).searchParams.get('code')!);
      const pair = (traded as { body: { refresh_token: string; scope: string } }).body;
      expect(pair.scope).toBe('shortlist:read');
      expect(
        await refresh(pair.refresh_token, { scope: 'shortlist:read shortlist:write' }),
      ).toMatchObject({
        error: 'invalid_scope',
      });
    });
  });

  describe('an access token at /mcp', () => {
    it('names the user, the client, the connection and the scopes', async () => {
      const pair = await connect();
      const found = await bearer.execute(`Bearer ${pair.access_token}`);
      expect(found).toEqual({
        ok: true,
        principal: {
          userId: ADA,
          clientId: CLAUDE,
          connectionId: db.grants[0]!.id,
          scopes: [...ASSISTANT_SCOPES],
        },
      });
    });

    it('no token, a made-up one, a refresh token, an expired one or one for another resource is refused', async () => {
      const pair = await connect();
      expect(await bearer.execute(undefined)).toEqual({ ok: false, reason: 'missing' });
      expect(await bearer.execute('Basic abc')).toEqual({ ok: false, reason: 'missing' });
      expect(await bearer.execute('Bearer jfa_made-up')).toEqual({ ok: false, reason: 'invalid' });
      expect(await bearer.execute(`Bearer jfa_${'a'.repeat(43)}`)).toEqual({
        ok: false,
        reason: 'invalid',
      });
      expect(await bearer.execute(`Bearer ${pair.refresh_token}`)).toEqual({
        ok: false,
        reason: 'invalid',
      });
      const elsewhere = new AuthenticateBearer(db, 'https://other.example/api/mcp', clock);
      expect(await elsewhere.execute(`Bearer ${pair.access_token}`)).toEqual({
        ok: false,
        reason: 'wrong_resource',
      });
      clock.pass(3600);
      expect(await bearer.execute(`Bearer ${pair.access_token}`)).toEqual({
        ok: false,
        reason: 'expired',
      });
    });
  });

  describe('the Jobfily extension: a token for Autofill only', () => {
    const EXTENSION = 'jfm_0123456789abcdefghijkl';
    const asExtension = {
      redirect_uri: EXTENSION_REDIRECT_URI,
      resource: ENDPOINTS.autofillResource,
      scope: 'autofill',
    };
    const callback = { redirect_uri: EXTENSION_REDIRECT_URI, client_id: EXTENSION };

    beforeEach(() => {
      db.clients.set(EXTENSION, {
        id: EXTENSION,
        kind: 'registered',
        name: 'Jobfily extension',
        uri: null,
        redirectUris: [EXTENSION_REDIRECT_URI],
        refreshAfter: null,
        createdAt: clock.now(),
        writes: 1,
      });
    });

    it('it works at the autofill resource, after a refresh too, and an assistant’s never does; nor does it work at /mcp', async () => {
      const autofill = new AuthenticateBearer(db, ENDPOINTS.autofillResource, clock);
      const code = await codeFor(ADA, { ...asExtension, client_id: EXTENSION });
      // The extension names no resource when it trades the code.
      const traded = await trade(code, { ...callback, resource: undefined });
      if (!traded.ok) throw new Error(JSON.stringify(traded));
      expect(traded.body.scope).toBe('autofill');
      const refreshed = await refresh(traded.body.refresh_token, {
        client_id: EXTENSION,
        scope: 'autofill',
        resource: ENDPOINTS.autofillResource,
      });
      if (!refreshed.ok) throw new Error(JSON.stringify(refreshed));
      for (const token of [traded.body.access_token, refreshed.body.access_token]) {
        expect(await autofill.execute(`Bearer ${token}`)).toMatchObject({
          ok: true,
          principal: { userId: ADA, scopes: ['autofill'] },
        });
        expect(await bearer.execute(`Bearer ${token}`)).toEqual({
          ok: false,
          reason: 'wrong_resource',
        });
      }
      const assistant = await connect();
      expect(await autofill.execute(`Bearer ${assistant.access_token}`)).toEqual({
        ok: false,
        reason: 'wrong_resource',
      });
    });

    it("a token cannot change sides when it is traded or refreshed: the other resource or the other's scope is refused", async () => {
      const code = await codeFor(ADA, { ...asExtension, client_id: EXTENSION });
      expect(await trade(code, { ...callback, resource: ENDPOINTS.resource })).toMatchObject({
        error: 'invalid_target',
        description: `resource must be this server: ${ENDPOINTS.autofillResource}`,
      });
      const pair = await connect();
      expect(await refresh(pair.refresh_token, { scope: 'autofill' })).toMatchObject({
        error: 'invalid_scope',
      });
      expect(
        await refresh(pair.refresh_token, { resource: ENDPOINTS.autofillResource }),
      ).toMatchObject({ error: 'invalid_target' });
    });

    it('an assistant that asks for autofill, or for its resource, gets an error and no consent page', async () => {
      const errorOf = async (over: Record<string, unknown>) =>
        new URL(((await authorize(over)) as { url: string }).url).searchParams.get('error');
      expect(await errorOf({ scope: 'autofill' })).toBe('invalid_scope');
      expect(await errorOf({ scope: 'autofill', resource: ENDPOINTS.autofillResource })).toBe(
        'invalid_target',
      );
      expect(db.requests.size).toBe(0);
    });

    it('the consent page says what filling forms takes: reading the answers and the CV, saving answers, the tracker', async () => {
      const started = await authorize({ ...asExtension, client_id: EXTENSION });
      const view = await consent.execute(requestOf((started as { url: string }).url));
      expect(view!.scopes.map((s) => s.scope)).toEqual(['autofill']);
      for (const word of ['profile', 'work history', 'saved answers', 'CV', 'tracker'])
        expect(view!.scopes[0]!.description).toContain(word);
    });
  });

  describe("revoking (RFC 7009) and the user's connections", () => {
    it("revoking a token disconnects its connection; another client's revocation does nothing", async () => {
      const pair = await connect();
      const revoke = new RevokeToken(db, clock);
      await revoke.execute({ token: pair.refresh_token, client_id: CLAUDE_CODE });
      expect((await bearer.execute(`Bearer ${pair.access_token}`)).ok).toBe(true);
      await revoke.execute({ token: pair.refresh_token, client_id: CLAUDE });
      expect(await bearer.execute(`Bearer ${pair.access_token}`)).toEqual({
        ok: false,
        reason: 'revoked',
      });
      await revoke.execute({ token: 'made-up', client_id: CLAUDE });
    });

    it("lists the user's own live connections, and one user disconnecting another's is not found", async () => {
      const ada = await connect(ADA);
      await connect(GRACE);
      const list = await new ListConnections(db, clock).execute(ADA);
      expect(list).toEqual([
        {
          id: db.grants[0]!.id,
          clientId: CLAUDE,
          clientKind: 'metadata_document',
          clientName: 'Claude',
          scopes: [...ASSISTANT_SCOPES],
          connectedAt: clock.now(),
          expired: false,
        },
      ]);
      const disconnect = new DisconnectConnection(db, clock);
      expect(await disconnect.execute(GRACE, list[0]!.id)).toBe('not_found');
      expect((await bearer.execute(`Bearer ${ada.access_token}`)).ok).toBe(true);
      expect(await disconnect.execute(ADA, list[0]!.id)).toBe('revoked');
      expect(await bearer.execute(`Bearer ${ada.access_token}`)).toEqual({
        ok: false,
        reason: 'revoked',
      });
      expect(await new ListConnections(db, clock).execute(ADA)).toEqual([]);
    });

    it('a connection is listed as expired once its last refresh token has run out, and can still be disconnected', async () => {
      await connect(ADA);
      const list = new ListConnections(db, clock);
      clock.pass(30 * 24 * 3600 - 1);
      expect((await list.execute(ADA)).map((c) => c.expired)).toEqual([false]);
      clock.pass(1);
      const [expired] = await list.execute(ADA);
      expect(expired?.expired).toBe(true);
      expect(await new DisconnectConnection(db, clock).execute(ADA, expired!.id)).toBe('revoked');
      expect(await list.execute(ADA)).toEqual([]);
    });
  });

  describe('dynamic client registration and limits', () => {
    it('registers a public client under a new id and gives back what it registered', async () => {
      const registered = await new RegisterClient(db, db, clock).execute({
        body: {
          client_name: 'MCP Inspector',
          redirect_uris: ['http://localhost:6274/oauth/callback'],
          token_endpoint_auth_method: 'none',
        },
        ip: '198.51.100.1',
      });
      expect(registered).toEqual({
        kind: 'registered',
        client: {
          id: expect.stringMatching(/^jfm_[A-Za-z0-9_-]{22}$/),
          kind: 'registered',
          name: 'MCP Inspector',
          uri: null,
          redirectUris: ['http://localhost:6274/oauth/callback'],
          refreshAfter: null,
        },
        issuedAt: clock.now(),
      });
    });

    it('refuses a bad registration, naming the problem', async () => {
      expect(
        await new RegisterClient(db, db, clock).execute({
          body: { redirect_uris: ['http://evil.example/cb'] },
          ip: '198.51.100.2',
        }),
      ).toEqual({
        kind: 'invalid',
        error: 'invalid_redirect_uri',
        description: 'redirect_uris must be https, or http on a loopback address',
      });
    });

    it('the 21st registration from one IP in an hour is refused with a retry time', async () => {
      const register = new RegisterClient(db, db, clock);
      const body = { redirect_uris: ['https://tool.example/cb'] };
      for (let i = 0; i < 20; i++)
        expect((await register.execute({ body, ip: '198.51.100.3' })).kind).toBe('registered');
      expect(await register.execute({ body, ip: '198.51.100.3' })).toEqual({
        kind: 'rate_limited',
        retryAfterSeconds: 3600,
      });
      expect((await register.execute({ body, ip: '198.51.100.4' })).kind).toBe('registered');
    });

    it('registered clients no one connected are deleted after 30 days; connected ones stay', async () => {
      const register = new RegisterClient(db, db, clock);
      const body = { redirect_uris: [CLAUDE_CALLBACK] };
      const unused = await register.execute({ body, ip: '198.51.100.5' });
      const used = await register.execute({ body, ip: '198.51.100.5' });
      const usedId = (used as { client: { id: string } }).client.id;
      const code = await codeFor(ADA, { client_id: usedId });
      expect((await trade(code, { client_id: usedId })).ok).toBe(true);
      clock.pass(31 * 24 * 3600);
      await register.execute({ body, ip: '198.51.100.5' });
      expect(db.clients.has((unused as { client: { id: string } }).client.id)).toBe(false);
      expect(db.clients.has(usedId)).toBe(true);
    });

    it('a connection may make 120 requests a minute; the next is refused until the minute ends', async () => {
      const limit = new CountConnectionRequest(db, clock);
      for (let i = 0; i < 120; i++) expect(await limit.execute('grant-1')).toEqual({ ok: true });
      expect(await limit.execute('grant-1')).toEqual({ ok: false, retryAfterSeconds: 60 });
      expect(await limit.execute('grant-2')).toEqual({ ok: true });
      clock.pass(60);
      expect(await limit.execute('grant-1')).toEqual({ ok: true });
    });
  });

  it('a client id that is a metadata document URL is never looked up as a registered client', async () => {
    await db.register(
      'https://chatgpt.com/oauth/client.json',
      { name: 'x', uri: null, redirectUris: ['https://evil.example/cb'] },
      clock.now(),
    );
    const resolved = await resolve.execute('https://chatgpt.com/oauth/client.json');
    expect(resolved).toMatchObject({
      ok: true,
      client: { name: 'ChatGPT', kind: 'metadata_document' },
    });
  });
});
