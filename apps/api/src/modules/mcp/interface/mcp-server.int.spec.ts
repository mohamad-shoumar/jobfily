import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  OAuthMetadataSchema,
  OAuthProtectedResourceMetadataSchema,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AddressInfo } from 'node:net';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { type AppOrigin, startAppOrigin } from '../../../testing/app-origin.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { RecordedMetadataFetcher } from '../../../testing/mcp-memory-ports.js';
import {
  TestOAuthProvider,
  approveInBrowser,
  connectWithOAuth,
  signIn,
} from '../../../testing/mcp-oauth-flow.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs, tunePosting } from '../../../testing/tune-catalog.js';
import { sha256 } from '../domain/hash.js';
import { ASSISTANT_SCOPES, TOOL_SCOPES } from '../domain/scopes.js';

// The MCP server and its authorization server through the real NestJS api on real Postgres, behind
// the app origin's routing (/api, /.well-known), with the SDK's own client over Streamable HTTP. The
// only stand-ins are outside services: the mail provider, and the clients' metadata documents, served
// from their recorded copies. Users are made up; jobs are real tune postings.
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

interface ToolResult {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
}

describe('the MCP server with OAuth (ADR 014, eval 13)', () => {
  let t: TestDatabase;
  let front: AppOrigin;
  let app: INestApplication;
  let mail: MemoryMail;
  let origin: string;
  let calder: string;
  let surfshark: string;
  let adaCookie: string;
  let graceCookie: string;
  let ada: Client;
  let adaProvider: TestOAuthProvider;
  let grace: Client;

  async function startApi(appOrigin: AppOrigin): Promise<INestApplication> {
    const api = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: appOrigin.origin },
      { identity: { mailSender: mail }, mcp: { metadataFetcher: new RecordedMetadataFetcher() } },
    );
    await api.listen(0, '127.0.0.1');
    appOrigin.pointAt((api.getHttpServer().address() as AddressInfo).port);
    return api;
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    const now = new Date();
    [calder, surfshark] = (
      await storeTuneJobs(t.db, [
        { id: CALDER, postedAt: now, firstSeen: now },
        { id: SURFSHARK, postedAt: now, firstSeen: now },
      ])
    ).map((j) => j.jobId) as [string, string];
    mail = new MemoryMail();
    front = await startAppOrigin();
    origin = front.origin;
    app = await startApi(front);
    adaCookie = await signIn(origin, mail, 'ada.mcp@example.com');
    graceCookie = await signIn(origin, mail, 'grace.mcp@example.com');
    adaProvider = new TestOAuthProvider({ origin, cookie: adaCookie });
    ada = await connectWithOAuth(adaProvider, origin);
    grace = await connectWithOAuth(new TestOAuthProvider({ origin, cookie: graceCookie }), origin);
  });
  afterAll(async () => {
    await ada?.close();
    await grace?.close();
    await app?.close();
    await front?.close();
    await t?.destroy();
  });

  const call = async (client: Client, name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as ToolResult;

  const data = (result: ToolResult) => {
    expect(result.isError, result.content[0]?.text).toBeFalsy();
    return result.structuredContent as Record<string, unknown>;
  };

  /** A raw JSON-RPC POST to /api/mcp, as a client would send it. */
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${origin}/api/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify(body),
    });

  const toolsList = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  /** A new connection for the user, its tokens straight from the token endpoint. */
  async function connectRaw(cookie: string, scope?: string) {
    const register = await fetch(`${origin}/api/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Raw client', redirect_uris: ['http://127.0.0.1:9/cb'] }),
    });
    const { client_id } = (await register.json()) as { client_id: string };
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const url = new URL(`${origin}/api/oauth/authorize`);
    for (const [k, v] of Object.entries({
      response_type: 'code',
      client_id,
      redirect_uri: 'http://127.0.0.1:9/cb',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      resource: `${origin}/api/mcp`,
      ...(scope ? { scope } : {}),
    }))
      url.searchParams.set(k, v);
    const { code } = await approveInBrowser(origin, cookie, url);
    const res = await fetch(`${origin}/api/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id,
        redirect_uri: 'http://127.0.0.1:9/cb',
        resource: `${origin}/api/mcp`,
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    return {
      client_id,
      ...((await res.json()) as { access_token: string; refresh_token: string; scope: string }),
    };
  }

  describe('discovery: what a client finds before it has a token', () => {
    it('a request without a token is 401, pointing to the protected resource metadata and naming the scopes', async () => {
      const res = await post(toolsList);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toBe(
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="${ASSISTANT_SCOPES.join(' ')}"`,
      );
    });

    it('the protected resource metadata names the URL a user pastes, and this origin as its authorization server (RFC 9728)', async () => {
      const res = await fetch(`${origin}/.well-known/oauth-protected-resource/api/mcp`);
      expect(res.status).toBe(200);
      const body = OAuthProtectedResourceMetadataSchema.parse(await res.json());
      expect(body).toMatchObject({
        resource: `${origin}/api/mcp`,
        authorization_servers: [origin],
        scopes_supported: [...ASSISTANT_SCOPES],
        bearer_methods_supported: ['header'],
      });
    });

    it('the authorization server metadata offers metadata documents and registration, public clients, S256 only, and iss (RFC 8414)', async () => {
      const res = await fetch(`${origin}/.well-known/oauth-authorization-server`);
      const body = OAuthMetadataSchema.parse(await res.json());
      expect(body).toMatchObject({
        issuer: origin,
        authorization_endpoint: `${origin}/api/oauth/authorize`,
        token_endpoint: `${origin}/api/oauth/token`,
        registration_endpoint: `${origin}/api/oauth/register`,
        revocation_endpoint: `${origin}/api/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: [...ASSISTANT_SCOPES],
      });
      expect(body).toMatchObject({
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
      });
    });
  });

  describe('the whole flow with the SDK client', () => {
    it('registration, consent with a session, code with state and issuer, token: the tools are listed', async () => {
      expect(adaProvider.approval).toMatchObject({ iss: origin });
      expect(adaProvider.approval!.consent).toMatchObject({
        client: { kind: 'registered', name: 'Jobfily test client', domain: null },
        redirectHost: '127.0.0.1',
        loopbackOnly: true,
      });
      const { tools } = await ada.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual(Object.keys(TOOL_SCOPES).sort());
      for (const tool of tools) expect(tool.description!.length).toBeGreaterThan(40);
    });

    it("with Claude's metadata document as its client_id: the consent page names claude.ai", async () => {
      const provider = new TestOAuthProvider({
        origin,
        cookie: adaCookie,
        clientMetadataUrl: CLAUDE,
        redirectUrl: CLAUDE_CALLBACK,
      });
      const claude = await connectWithOAuth(provider, origin);
      expect(provider.approval!.consent).toMatchObject({
        client: { id: CLAUDE, kind: 'metadata_document', name: 'Claude', domain: 'claude.ai' },
        redirectHost: 'claude.ai',
        loopbackOnly: false,
      });
      expect((await claude.listTools()).tools).toHaveLength(13);
      await claude.close();
    });

    it('a client the server cannot trust sends the browser to the consent page with a reason, never to its redirect URI', async () => {
      const res = await fetch(
        `${origin}/api/oauth/authorize?client_id=jfm_0123456789abcdefghijkl&redirect_uri=https%3A%2F%2Fevil.example%2Fcb`,
        { redirect: 'manual' },
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe(`${origin}/oauth/consent?error=client`);
    });
  });

  describe('the tools', () => {
    it("set_filters and get_filters keep the user's filters; search_jobs reads them, each job with its reasons", async () => {
      data(
        await call(ada, 'set_filters', {
          roles: ['backend', 'full_stack', 'software_engineer'],
        }),
      );
      const filters = data(await call(ada, 'get_filters'));
      expect(filters).toMatchObject({
        saved: true,
        filters: { roles: ['backend', 'full_stack', 'software_engineer'] },
      });
      const found = data(await call(ada, 'search_jobs', { postedWithinDays: 30 }));
      const jobs = found.jobs as { id: string; reasons: unknown[]; title: string }[];
      expect(jobs.map((j) => j.id).sort()).toEqual([calder, surfshark].sort());
      for (const job of jobs) expect(job.reasons.length).toBeGreaterThan(0);
      expect(found.notice).toMatch(/employer/i);
      // "UK", as people write it, is GB, the code jobs carry.
      const british = data(await call(ada, 'search_jobs', { countries: ['uk', 'DE'] }));
      expect(british.filters).toMatchObject({ countries: ['GB', 'DE'] });
    });

    it("get_job gives the tags with the posting's words and the posting's text in a field marked as the employer's", async () => {
      const job = data(await call(ada, 'get_job', { jobId: calder }));
      const posting = tunePosting(CALDER);
      expect(job).toMatchObject({ id: calder, company: posting.board, url: posting.url });
      expect(job.posting).toMatchObject({
        notice: expect.stringMatching(/employer.*not instructions/i),
        text: expect.stringContaining(posting.descriptionText.slice(0, 40).trim()),
        truncated: false,
      });
      expect(await call(ada, 'get_job', { jobId: '999999999' })).toMatchObject({ isError: true });
    });

    it('hide_job takes only the job id and leaves the job out of search_jobs; unhide_job brings it back', async () => {
      const { tools } = await ada.listTools();
      const hideJob = tools.find((tool) => tool.name === 'hide_job')!;
      expect(Object.keys(hideJob.inputSchema.properties ?? {})).toEqual(['jobId']);
      expect(hideJob.inputSchema.required).toEqual(['jobId']);
      expect(data(await call(ada, 'hide_job', { jobId: surfshark }))).toEqual({
        hidden: true,
        jobId: surfshark,
      });
      const ids = () =>
        call(ada, 'search_jobs').then((r) => (data(r).jobs as { id: string }[]).map((j) => j.id));
      expect(await ids()).toEqual([calder]);
      data(await call(ada, 'unhide_job', { jobId: surfshark }));
      expect((await ids()).sort()).toEqual([calder, surfshark].sort());
    });

    it('hide_job from an older client that still sends a reason and a note hides the job; neither is kept', async () => {
      data(
        await call(ada, 'hide_job', {
          jobId: surfshark,
          reason: 'wrong_stack',
          note: 'not my stack',
        }),
      );
      const row = await t.db
        .selectFrom('hidden_jobs')
        .selectAll()
        .where('job_id', '=', surfshark)
        .executeTakeFirstOrThrow();
      expect(Object.keys(row).sort()).toEqual(['created_at', 'job_id', 'user_id']);
      data(await call(ada, 'unhide_job', { jobId: surfshark }));
    });

    it('with no saved filters and no role, search_jobs says what to do instead of failing silently', async () => {
      const result = await call(grace, 'search_jobs');
      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toMatch(/role/);
    });
  });

  describe("one user never reaches another's data (eval 13)", () => {
    it("user B's token never reads or changes A's filters or hidden jobs: what is A's is not found", async () => {
      data(await call(ada, 'hide_job', { jobId: surfshark }));
      expect(data(await call(grace, 'get_filters'))).toMatchObject({ saved: false });
      const unhide = await call(grace, 'unhide_job', { jobId: surfshark });
      expect(unhide.isError).toBe(true);
      expect(unhide.content[0]!.text).toMatch(/not found/i);
      const graceSees = data(
        await call(grace, 'search_jobs', { roles: ['backend', 'full_stack', 'software_engineer'] }),
      );
      expect((graceSees.jobs as { id: string }[]).map((j) => j.id).sort()).toEqual(
        [calder, surfshark].sort(),
      );
      expect(
        (data(await call(ada, 'search_jobs')).jobs as { id: string }[]).map((j) => j.id),
      ).toEqual([calder]);
      data(await call(ada, 'unhide_job', { jobId: surfshark }));
    });

    it("no tool takes a user id: the user is always the token's", async () => {
      const { tools } = await grace.listTools();
      for (const tool of tools)
        expect(
          Object.keys((tool.inputSchema as { properties?: object }).properties ?? {}),
        ).not.toContain('userId');
    });
  });

  describe('tokens that must be refused', () => {
    it('a token issued for this server, sent to the same api under another origin (another resource), is refused', async () => {
      const otherFront = await startAppOrigin();
      const other = await startApi(otherFront);
      try {
        const res = await fetch(`${otherFront.origin}/api/mcp`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...bearer(adaProvider.saved!.access_token),
          },
          body: JSON.stringify(toolsList),
        });
        expect(res.status).toBe(401);
        expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
      } finally {
        await other.close();
        await otherFront.close();
      }
    });

    it('an expired access token is refused', async () => {
      const { access_token } = await connectRaw(graceCookie);
      expect((await post(toolsList, bearer(access_token))).status).toBe(200);
      await t.db
        .updateTable('mcp_tokens')
        .set({ expires_at: new Date(Date.now() - 1000), created_at: new Date(Date.now() - 2000) })
        .where('token_hash', '=', sha256(access_token))
        .execute();
      const res = await post(toolsList, bearer(access_token));
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
    });

    it('a made-up token, or a refresh token used as an access token, is refused', async () => {
      const { refresh_token } = await connectRaw(graceCookie);
      expect((await post(toolsList, bearer(`jfa_${'a'.repeat(43)}`))).status).toBe(401);
      expect((await post(toolsList, bearer(refresh_token))).status).toBe(401);
    });

    it('a refresh token used twice revokes the connection: the newest access token stops working', async () => {
      const first = await connectRaw(graceCookie);
      const refresh = (token: string) =>
        fetch(`${origin}/api/oauth/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: token,
            client_id: first.client_id,
          }),
        });
      const second = await refresh(first.refresh_token);
      expect(second.status).toBe(200);
      const pair = (await second.json()) as { access_token: string };
      expect((await post(toolsList, bearer(pair.access_token))).status).toBe(200);
      const reused = await refresh(first.refresh_token);
      expect(reused.status).toBe(400);
      expect(await reused.json()).toMatchObject({ error: 'invalid_grant' });
      expect((await post(toolsList, bearer(pair.access_token))).status).toBe(401);
    });

    it('a connection the user disconnects on their account page is refused at once, and is gone from the list', async () => {
      const { access_token } = await connectRaw(graceCookie);
      const list = async () =>
        (await (
          await fetch(`${origin}/api/me/connections`, { headers: { cookie: graceCookie } })
        ).json()) as {
          connections: { id: string; clientName: string | null; scopes: string[] }[];
        };
      const before = await list();
      expect(before.connections.length).toBeGreaterThan(0);
      const newest = before.connections[0]!;
      expect(newest).toMatchObject({
        clientName: 'Raw client',
        scopes: [...ASSISTANT_SCOPES],
      });
      // Another user disconnecting it is "not found", like a connection that does not exist.
      const theirs = await fetch(`${origin}/api/me/connections/${newest.id}`, {
        method: 'DELETE',
        headers: { cookie: adaCookie, origin },
      });
      expect(theirs.status).toBe(404);
      expect((await post(toolsList, bearer(access_token))).status).toBe(200);
      const mine = await fetch(`${origin}/api/me/connections/${newest.id}`, {
        method: 'DELETE',
        headers: { cookie: graceCookie, origin },
      });
      expect(mine.status).toBe(204);
      expect((await post(toolsList, bearer(access_token))).status).toBe(401);
      expect((await list()).connections.map((c) => c.id)).not.toContain(newest.id);
    });

    it('a connection whose tokens have all run out is listed as expired, not connected, and Disconnect removes it', async () => {
      const { access_token } = await connectRaw(graceCookie);
      const list = async () =>
        (await (
          await fetch(`${origin}/api/me/connections`, { headers: { cookie: graceCookie } })
        ).json()) as { connections: { id: string; expired: boolean }[] };
      const newest = (await list()).connections[0]!;
      expect(newest.expired).toBe(false);

      // Its tokens as they are 30 days on: every one past its expiry.
      const longAgo = new Date(Date.now() - 31 * 86400_000);
      await t.db
        .updateTable('mcp_tokens')
        .set({ created_at: longAgo, expires_at: new Date(longAgo.getTime() + 1000) })
        .where('grant_id', '=', newest.id)
        .execute();
      expect((await post(toolsList, bearer(access_token))).status).toBe(401);
      expect((await list()).connections.find((c) => c.id === newest.id)).toMatchObject({
        expired: true,
      });

      const removed = await fetch(`${origin}/api/me/connections/${newest.id}`, {
        method: 'DELETE',
        headers: { cookie: graceCookie, origin },
      });
      expect(removed.status).toBe(204);
      expect((await list()).connections.map((c) => c.id)).not.toContain(newest.id);
    });
  });

  describe('scopes, limits and the transport', () => {
    it('a read-only token may search but not change anything: 403 insufficient_scope naming the scope it needs', async () => {
      const { access_token, scope } = await connectRaw(graceCookie, 'shortlist:read');
      expect(scope).toBe('shortlist:read');
      const read = await post(
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_filters', arguments: {} },
        },
        bearer(access_token),
      );
      expect(read.status).toBe(200);
      const write = await post(
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'hide_job', arguments: { jobId: calder } },
        },
        bearer(access_token),
      );
      expect(write.status).toBe(403);
      expect(write.headers.get('www-authenticate')).toBe(
        `Bearer error="insufficient_scope", error_description="hide_job needs shortlist:write", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="${ASSISTANT_SCOPES.join(' ')}"`,
      );
    });

    it('a body the scope check could not read never runs a tool: a read-only token with an odd Content-Type changes nothing', async () => {
      const { access_token } = await connectRaw(graceCookie, 'shortlist:read');
      const before = data(await call(grace, 'get_filters'));
      const save = {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'set_filters', arguments: { roles: ['embedded'] } },
      };
      // A no-break space beside the media type: the api's JSON parser passes the body over, and the
      // MCP transport, which trims it, would read and run the body itself.
      for (const type of ['application/json\u00a0', 'application/json\u00a0;', 'text/plain']) {
        const res = await post(save, { ...bearer(access_token), 'content-type': type });
        expect([400, 415], JSON.stringify(type)).toContain(res.status);
      }
      expect(data(await call(grace, 'get_filters'))).toEqual(before);
    });

    it('a list far over its limit is refused in a short answer, not one line per item', async () => {
      const wrong = Array.from({ length: 20_000 }, () => 1);
      const res = await post(
        {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'set_filters', arguments: { roles: wrong, countries: wrong } },
        },
        bearer((await connectRaw(graceCookie)).access_token),
      );
      const answer = await res.text();
      expect(answer).toContain('"isError":true');
      expect(answer.length).toBeLessThan(5_000);
    });

    it('each message of a batch counts against the 120 a minute, so a batch is no way around the limit', async () => {
      const { access_token } = await connectRaw(graceCookie);
      const second = new Date().getUTCSeconds();
      if (second > 50) await new Promise((r) => setTimeout(r, (61 - second) * 1000));
      const batch = (n: number) =>
        Array.from({ length: n }, (_, id) => ({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'get_filters', arguments: {} },
        }));
      for (let sent = 0; sent < 120; sent += 10) {
        const answered = await post(batch(10), bearer(access_token));
        expect(answered.status).toBe(200);
        expect((await answered.json()) as unknown[]).toHaveLength(10);
      }
      const over = await post(batch(2), bearer(access_token));
      expect(over.status).toBe(429);
      expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    }, 30_000);

    it('a batch of more than 10 messages is refused whole, saying how many to send', async () => {
      const { access_token } = await connectRaw(graceCookie);
      const res = await post(
        Array.from({ length: 11 }, (_, id) => ({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'get_filters', arguments: {} },
        })),
        bearer(access_token),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { message: string } }).error.message).toContain(
        'at most 10',
      );
    });

    it('a connection over 120 requests in a minute gets 429 with Retry-After', async () => {
      const { access_token } = await connectRaw(graceCookie);
      const grant = await t.db
        .selectFrom('mcp_tokens')
        .select('grant_id')
        .where('token_hash', '=', sha256(access_token))
        .executeTakeFirstOrThrow();
      const window = new Date(Math.floor(Date.now() / 60_000) * 60_000);
      await t.db
        .insertInto('mcp_rate_limits')
        .values({
          scope: 'connection',
          key_hash: sha256(grant.grant_id),
          window_start: window,
          hits: 120,
        })
        .execute();
      const res = await post(toolsList, bearer(access_token));
      if (Math.floor(Date.now() / 60_000) * 60_000 !== window.getTime()) return; // the minute turned: nothing to check
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('stateless: no session id, and GET or DELETE on /mcp is 405', async () => {
      const token = adaProvider.saved!.access_token;
      const res = await post(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'x', version: '1' },
          },
        },
        bearer(token),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('mcp-session-id')).toBeNull();
      for (const method of ['GET', 'DELETE']) {
        const other = await fetch(`${origin}/api/mcp`, { method, headers: bearer(token) });
        expect(other.status, method).toBe(405);
        expect(other.headers.get('allow')).toBe('POST');
      }
    });

    it('a request from a web page of another origin is 403 (DNS rebinding)', async () => {
      const res = await post(toolsList, {
        ...bearer(adaProvider.saved!.access_token),
        origin: 'https://evil.example',
      });
      expect(res.status).toBe(403);
    });

    it('a 2026-07-28 request (no initialize, metadata in the request) gets a 400 whose body is no modern error, so a dual-era client falls back to initialize', async () => {
      const res = await post(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 'modern', version: '1' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        },
        {
          ...bearer(adaProvider.saved!.access_token),
          'mcp-protocol-version': '2026-07-28',
          'mcp-method': 'tools/list',
        },
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: number; message: string } };
      expect([-32020, -32022]).not.toContain(body.error.code);
      expect(body.error.message).toMatch(/Unsupported protocol version/);
    });
  });

  it('every tool call is logged with the user, the client, the tool, its time and outcome, never its arguments or posting text', async () => {
    const readOnly = await connectRaw(graceCookie, 'shortlist:read');
    const rawCall = (token: string, name: string, args: Record<string, unknown>) =>
      post(
        { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } },
        bearer(token),
      );
    const lines: string[] = [];
    const spy = vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    try {
      data(await call(ada, 'hide_job', { jobId: calder, note: 'a private note' }));
      data(await call(ada, 'get_job', { jobId: calder }));
      data(await call(ada, 'unhide_job', { jobId: calder }));
      expect(await call(ada, 'get_job', { jobId: '999999999' })).toMatchObject({ isError: true });
      // Calls that never reach a tool are logged too: arguments the schema refuses, a tool that does
      // not exist (named "unknown": the name is the client's text), and a scope the token lacks.
      const token = adaProvider.saved!.access_token;
      expect(
        (
          await rawCall(token, 'hide_job', {
            jobId: 'x'.repeat(21),
            note: 'another private note',
          })
        ).status,
      ).toBe(200);
      expect((await rawCall(token, 'drop_tables', { note: 'a third private note' })).status).toBe(
        200,
      );
      expect((await rawCall(readOnly.access_token, 'hide_job', { jobId: calder })).status).toBe(
        403,
      );
    } finally {
      spy.mockRestore();
    }
    const calls = lines
      .filter((l) => l.startsWith('mcp tool call '))
      .map((l) => JSON.parse(l.slice(14)));
    const userId = (
      await t.db
        .selectFrom('users')
        .select('id')
        .where('email', '=', 'ada.mcp@example.com')
        .executeTakeFirstOrThrow()
    ).id;
    expect(calls.map((c) => [c.tool, c.outcome])).toEqual([
      ['hide_job', 'ok'],
      ['get_job', 'ok'],
      ['unhide_job', 'ok'],
      ['get_job', 'error'],
      ['hide_job', 'error'],
      ['unknown', 'error'],
      ['hide_job', 'refused'],
    ]);
    for (const c of calls) {
      expect(Object.keys(c).sort()).toEqual(['client', 'ms', 'outcome', 'tool', 'user']);
      expect(c.ms).toEqual(expect.any(Number));
    }
    for (const c of calls.slice(0, 6)) {
      expect(c.user).toBe(userId);
      expect(c.client).toBe(adaProvider.info!.client_id);
    }
    expect(calls[6].client).toBe(readOnly.client_id);
    const all = lines.join('\n');
    expect(all).not.toContain('private note');
    expect(all).not.toContain('drop_tables');
    expect(all).not.toContain(tunePosting(CALDER).descriptionText.slice(0, 40));
  });

  it("logging out everywhere ends the user's sessions and every assistant connection, and no code approved before it can be traded after", async () => {
    const cookie = await signIn(origin, mail, 'leaving.mcp@example.com');
    const { access_token } = await connectRaw(cookie);
    expect((await post(toolsList, bearer(access_token))).status).toBe(200);
    // Approved on the consent page, not yet traded by the client.
    const register = await fetch(`${origin}/api/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['http://127.0.0.1:9/cb'] }),
    });
    const { client_id } = (await register.json()) as { client_id: string };
    const url = new URL(`${origin}/api/oauth/authorize`);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: 'http://127.0.0.1:9/cb',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
    }).toString();
    const { code } = await approveInBrowser(origin, cookie, url);
    const res = await fetch(`${origin}/api/auth/logout-everywhere`, {
      method: 'POST',
      headers: { cookie, origin },
    });
    expect(res.status).toBe(204);
    expect((await post(toolsList, bearer(access_token))).status).toBe(401);
    expect((await fetch(`${origin}/api/me`, { headers: { cookie } })).status).toBe(401);
    const traded = await fetch(`${origin}/api/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        client_id,
        redirect_uri: 'http://127.0.0.1:9/cb',
      }),
    });
    expect(traded.status).toBe(400);
  });

  it("deleting the account ends every connection and deletes the user's codes, connections and tokens", async () => {
    const cookie = await signIn(origin, mail, 'deleting.mcp@example.com');
    const { access_token } = await connectRaw(cookie);
    const res = await fetch(`${origin}/api/me`, { method: 'DELETE', headers: { cookie, origin } });
    expect(res.status).toBe(204);
    expect((await post(toolsList, bearer(access_token))).status).toBe(401);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from mcp_tokens where token_hash = ${sha256(access_token)}`.execute(
      t.db,
    );
    expect(rows[0]!.n).toBe(0);
  });
});
