import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryMcp, RecordedMetadataFetcher } from '../../../testing/mcp-memory-ports.js';
import type { NewTokens } from './ports/authorization-store.js';
import { mcpEndpoints } from '../domain/resource.js';
import { ASSISTANT_SCOPES } from '../domain/scopes.js';
import { ResolveClient } from './clients.js';
import { DisconnectConnection } from './connections.js';
import { AnswerConsent, GetConsent, IssueTokens, StartAuthorization } from './oauth.js';

// What the token endpoint tells a client, word for word (RFC 6749 section 5.2: error and
// error_description), and what it does when two requests race for one code or refresh token.
const ENDPOINTS = mcpEndpoints('https://jobs.example.com');
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const ADA = '6f1c1d2e-0000-4000-8000-00000000000a';
const T0 = new Date('2026-12-03T12:00:00Z');

/** A store where another request trades the code between this one's read and its write. */
class CodeRace extends MemoryMcp {
  override async redeemCode(codeHash: Buffer, tokens: NewTokens, now: Date) {
    await super.redeemCode(codeHash, tokens, now);
    return null;
  }
}

/** A store where another request uses the refresh token between this one's read and its write. */
class RefreshRace extends MemoryMcp {
  override async rotateRefreshToken(): Promise<boolean> {
    return false;
  }
}

describe('the token endpoint, word for word', () => {
  let db: MemoryMcp;
  let now: Date;
  const clock = { now: () => new Date(now) };

  beforeEach(() => {
    db = new MemoryMcp();
    now = T0;
  });

  async function codeFor(store: MemoryMcp): Promise<string> {
    const resolve = new ResolveClient(store, new RecordedMetadataFetcher(), clock);
    const started = await new StartAuthorization(resolve, store, ENDPOINTS, clock).execute(
      {
        response_type: 'code',
        client_id: CLAUDE,
        redirect_uri: CALLBACK,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
      },
      '198.51.100.70',
    );
    const id = new URL((started as { url: string }).url).searchParams.get('request')!;
    const approved = await new AnswerConsent(store, ENDPOINTS.issuer, clock).approve(ADA, id);
    return new URL(approved!.redirectTo).searchParams.get('code')!;
  }

  const form = (code: string, over: Record<string, unknown> = {}) => ({
    grant_type: 'authorization_code',
    code,
    code_verifier: VERIFIER,
    client_id: CLAUDE,
    redirect_uri: CALLBACK,
    ...over,
  });

  it('names each problem of a code exchange', async () => {
    const tokens = new IssueTokens(db, ENDPOINTS, clock);
    const cases: [Record<string, unknown>, string, string][] = [
      [
        { grant_type: 'password' },
        'unsupported_grant_type',
        'grant_type must be authorization_code or refresh_token',
      ],
      [
        { grant_type: undefined },
        'unsupported_grant_type',
        'grant_type must be authorization_code or refresh_token',
      ],
      [{ client_id: undefined }, 'invalid_request', 'client_id is missing'],
      [{ code: 'jfc_nope' }, 'invalid_grant', 'the code is not valid'],
      [{ code: `jfc_${'a'.repeat(43)}` }, 'invalid_grant', 'the code is not valid'],
      [
        { client_id: 'https://chatgpt.com/oauth/client.json' },
        'invalid_grant',
        'the code was issued to another client',
      ],
      [
        { redirect_uri: 'https://claude.ai/other' },
        'invalid_grant',
        'redirect_uri differs from the authorization request',
      ],
      [
        { code_verifier: 'x'.repeat(43) },
        'invalid_grant',
        'code_verifier does not match the code challenge',
      ],
      [
        { resource: 'https://other.example/mcp' },
        'invalid_target',
        'resource must be this server: https://jobs.example.com/api/mcp',
      ],
    ];
    for (const name of [
      'grant_type',
      'code',
      'code_verifier',
      'client_id',
      'redirect_uri',
      'refresh_token',
      'scope',
      'resource',
    ])
      cases.push([{ [name]: ['a', 'b'] }, 'invalid_request', `${name} must be given once`]);
    for (const [over, error, description] of cases) {
      const answer = await tokens.execute(form(await codeFor(db), over));
      expect(answer, JSON.stringify(over)).toEqual({ ok: false, status: 400, error, description });
    }
  });

  it('a code past its minute: "the code expired"; at its expiry it is already expired', async () => {
    const code = await codeFor(db);
    now = new Date(T0.getTime() + 60_000);
    expect(await new IssueTokens(db, ENDPOINTS, clock).execute(form(code))).toEqual({
      ok: false,
      status: 400,
      error: 'invalid_grant',
      description: 'the code expired',
    });
  });

  it('a code used twice: "the code was used already", and the connection it made is revoked as a code reuse', async () => {
    const tokens = new IssueTokens(db, ENDPOINTS, clock);
    const code = await codeFor(db);
    expect((await tokens.execute(form(code))).ok).toBe(true);
    expect(await tokens.execute(form(code))).toEqual({
      ok: false,
      status: 400,
      error: 'invalid_grant',
      description: 'the code was used already',
    });
    expect(db.grants[0]).toMatchObject({ revokedReason: 'code_reuse' });
  });

  it('a used code that made no connection revokes nothing', async () => {
    const code = await codeFor(db);
    db.codes.get(createHash('sha256').update(code).digest('hex'))!.usedAt = T0;
    const answer = await new IssueTokens(db, ENDPOINTS, clock).execute(form(code));
    expect(answer).toMatchObject({
      error: 'invalid_grant',
      description: 'the code was used already',
    });
    expect(db.grants).toEqual([]);
  });

  it('a code another request traded first: "the code was used already", and that connection is revoked', async () => {
    const racing = new CodeRace();
    const answer = await new IssueTokens(racing, ENDPOINTS, clock).execute(
      form(await codeFor(racing)),
    );
    expect(answer).toEqual({
      ok: false,
      status: 400,
      error: 'invalid_grant',
      description: 'the code was used already',
    });
    expect(racing.grants.map((g) => g.revokedReason)).toEqual(['code_reuse']);
  });

  describe('refresh', () => {
    async function connected(store: MemoryMcp) {
      const answer = await new IssueTokens(store, ENDPOINTS, clock).execute(
        form(await codeFor(store)),
      );
      return (answer as { body: { refresh_token: string; access_token: string } }).body;
    }
    const refresh = (store: MemoryMcp, token: string, over: Record<string, unknown> = {}) =>
      new IssueTokens(store, ENDPOINTS, clock).execute({
        grant_type: 'refresh_token',
        refresh_token: token,
        client_id: CLAUDE,
        ...over,
      });

    it('names each problem', async () => {
      const pair = await connected(db);
      expect(await refresh(db, 'nope')).toEqual({
        ok: false,
        status: 400,
        error: 'invalid_grant',
        description: 'the refresh token is not valid',
      });
      expect(await refresh(db, `jfr_${'a'.repeat(43)}`)).toMatchObject({
        description: 'the refresh token is not valid',
      });
      expect(
        await refresh(db, pair.refresh_token, {
          client_id: 'https://chatgpt.com/oauth/client.json',
        }),
      ).toMatchObject({
        error: 'invalid_grant',
        description: 'the refresh token is wrong_client',
      });
      expect(await refresh(db, pair.refresh_token, { scope: 'admin' })).toMatchObject({
        error: 'invalid_scope',
        description: 'a refresh cannot add scopes the user did not grant',
      });
      expect(
        await refresh(db, pair.refresh_token, { resource: 'https://other.example/mcp' }),
      ).toMatchObject({
        error: 'invalid_target',
        description: 'resource must be this server: https://jobs.example.com/api/mcp',
      });
      expect(
        await refresh(db, pair.refresh_token, {
          scope: 'shortlist:read',
          resource: ENDPOINTS.resource,
        }),
      ).toMatchObject({
        ok: true,
        body: { scope: ASSISTANT_SCOPES.join(' ') },
      });
      expect(await refresh(db, pair.refresh_token)).toEqual({
        ok: false,
        status: 400,
        error: 'invalid_grant',
        description: 'the refresh token was used already; the connection is revoked',
      });
      expect(db.grants[0]).toMatchObject({ revokedReason: 'refresh_reuse' });
    });

    it('a refresh another request made first counts as a reuse: the connection is revoked', async () => {
      const store = new RefreshRace();
      const pair = await connected(store);
      expect(await refresh(store, pair.refresh_token)).toEqual({
        ok: false,
        status: 400,
        error: 'invalid_grant',
        description: 'the refresh token was used already; the connection is revoked',
      });
      expect(store.grants[0]).toMatchObject({ revokedReason: 'refresh_reuse' });
    });
  });

  describe('the consent requests', () => {
    it('an id that is not a consent request id is never looked up; one whose client is gone shows nothing', async () => {
      const consent = new GetConsent(db, db, clock);
      const answer = new AnswerConsent(db, ENDPOINTS.issuer, clock);
      expect(await consent.execute('jfc_not-a-request')).toBeNull();
      expect(await answer.approve(ADA, 'jfc_not-a-request')).toBeNull();
      expect(await answer.deny('jfc_not-a-request')).toBeNull();
      const resolve = new ResolveClient(db, new RecordedMetadataFetcher(), clock);
      const started = await new StartAuthorization(resolve, db, ENDPOINTS, clock).execute(
        {
          response_type: 'code',
          client_id: CLAUDE,
          redirect_uri: CALLBACK,
          code_challenge: CHALLENGE,
          code_challenge_method: 'S256',
        },
        '198.51.100.70',
      );
      db.clients.delete(CLAUDE);
      expect(
        await consent.execute(
          new URL((started as { url: string }).url).searchParams.get('request')!,
        ),
      ).toBeNull();
    });
  });

  it("disconnecting records the user's own choice as the reason; an id that is not a uuid is not found", async () => {
    const answer = await new IssueTokens(db, ENDPOINTS, clock).execute(form(await codeFor(db)));
    expect(answer.ok).toBe(true);
    const disconnect = new DisconnectConnection(db, clock);
    const id = db.grants[0]!.id;
    expect(await disconnect.execute(ADA, `x${id}`)).toBe('not_found');
    expect(await disconnect.execute(ADA, `${id}x`)).toBe('not_found');
    expect(db.grants[0]!.revokedAt).toBeNull();
    expect(await disconnect.execute(ADA, id)).toBe('revoked');
    expect(db.grants[0]!.revokedReason).toBe('user');
  });
});
