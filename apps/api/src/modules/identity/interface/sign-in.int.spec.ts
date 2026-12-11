import type { INestApplication } from '@nestjs/common';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi, createWorker } from '../../../bootstrap.js';
import { ConfigError } from '../../../config/config.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { USER_SCOPED_TABLES } from '../../../database/user-scope.js';
import { sha256 } from '../domain/secrets.js';

// The whole email sign-in through the real NestJS app on real Postgres. The only stand-in is the mail
// provider (an outside service): links are read from what the app asked it to send.
const APP = 'http://127.0.0.1:5173';
const COOKIE =
  /^jobfily_session=([A-Za-z0-9_-]{43}); Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/;

describe('email sign-in, sessions and account deletion over HTTP (ADR 009, eval 13)', () => {
  let t: TestDatabase;
  let app: INestApplication;
  let mail: MemoryMail;
  let ip = 1;

  beforeAll(async () => {
    t = await createTestDatabase();
    mail = new MemoryMail();
    app = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1' },
      { identity: { mailSender: mail } },
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });
  beforeEach(() => {
    mail.sent = [];
    // Each test asks from its own address, so the per-IP limit of one test never reaches another.
    ip++;
  });

  const http = () => request(app.getHttpServer());
  const from = () => `198.51.100.${ip}`;

  const askLink = (email: unknown, headers: Record<string, string> = { Origin: APP }) =>
    http().post('/auth/email/start').set(headers).set('X-Forwarded-For', from()).send({ email });

  const tokenOf = (link: string) => new URL(link).hash.replace(/^#token=/, '');

  const useLink = (token: unknown, headers: Record<string, string> = { Origin: APP }) =>
    http().post('/auth/email/verify').set(headers).send({ token });

  /** Signs in by email; the session cookie to send back, as "name=value". */
  async function signIn(email: string): Promise<string> {
    await askLink(email).expect(202);
    const res = await useLink(tokenOf(mail.sent.at(-1)!.link)).expect(200);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    return cookie!.split(';')[0]!;
  }

  /**
   * Connects an MCP client for the signed-in user through the OAuth routes (ADR 014): registration,
   * the authorization request, the consent page's approval, and, when `trade` is true, the token.
   */
  async function connectAssistant(cookie: string, trade: boolean): Promise<void> {
    const redirect = 'http://127.0.0.1:9/cb';
    const { body: client } = await http()
      .post('/oauth/register')
      .send({ client_name: 'Deletion test client', redirect_uris: [redirect] })
      .expect(201);
    const authorize = await http()
      .get('/oauth/authorize')
      .query({
        response_type: 'code',
        client_id: client.client_id,
        redirect_uri: redirect,
        code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        code_challenge_method: 'S256',
        resource: `${APP}/api/mcp`,
      })
      .expect(302);
    const request = new URL(authorize.headers.location!).searchParams.get('request')!;
    const { body: approved } = await http()
      .post(`/oauth/requests/${request}/approve`)
      .set('Cookie', cookie)
      .set('Origin', APP)
      .send({})
      .expect(200);
    if (!trade) return;
    await http()
      .post('/oauth/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: new URL(approved.redirectTo).searchParams.get('code')!,
        code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        client_id: client.client_id,
        redirect_uri: redirect,
      })
      .expect(200);
  }

  const me = (cookie?: string) => {
    const req = http().get('/me');
    return cookie ? req.set('Cookie', cookie) : req;
  };

  it('GET /auth/options says Google sign-in is off when it is not configured', async () => {
    expect((await http().get('/auth/options').expect(200)).body).toEqual({ google: false });
  });

  describe('POST /auth/email/start', () => {
    it('answers 202 the same for an address with an account and one without', async () => {
      await signIn('ada@example.com');
      mail.sent = [];
      const known = await askLink('ada@example.com').expect(202);
      const unknown = await askLink('nobody@example.com').expect(202);
      expect(known.body).toEqual({ sent: true });
      expect(unknown.body).toEqual(known.body);
      expect(mail.sent.map((m) => m.to)).toEqual(['ada@example.com', 'nobody@example.com']);
    });

    it('sends a link to the web page, with the token in the fragment', async () => {
      await askLink('ada@example.com').expect(202);
      expect(mail.sent[0]!.link).toMatch(
        /^http:\/\/127\.0\.0\.1:5173\/sign-in\/email#token=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/,
      );
    });

    it('answers 400 to an address that is not one, or no address', async () => {
      expect((await askLink('not-an-email').expect(400)).body).toEqual({ error: 'invalid_email' });
      await askLink(undefined).expect(400);
      expect(mail.sent).toEqual([]);
    });

    it('answers 429 with Retry-After to the 6th request for one address in 15 minutes', async () => {
      for (let i = 0; i < 5; i++) await askLink('limit@example.com').expect(202);
      const res = await askLink('limit@example.com').expect(429);
      expect(res.body).toEqual({ error: 'rate_limited' });
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(900);
      expect(mail.sent).toHaveLength(5);
    });

    it('refuses a request from another site, or with no Origin, with 403 (CSRF), sending nothing', async () => {
      await askLink('ada@example.com', { Origin: 'https://evil.example' }).expect(403);
      await askLink('ada@example.com', {}).expect(403);
      expect(mail.sent).toEqual([]);
    });
  });

  describe('POST /auth/email/verify', () => {
    it('signs in: a session cookie (httpOnly, SameSite=Lax, 30 days, no Secure on localhost http) and the email', async () => {
      await askLink('Grace@Example.com').expect(202);
      const res = await useLink(tokenOf(mail.sent[0]!.link)).expect(200);
      expect(res.body).toEqual({ email: 'grace@example.com' });
      const cookies = res.headers['set-cookie'] as unknown as string[];
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatch(COOKIE);
    });

    it('stores only the hash of the session token', async () => {
      const cookie = await signIn('hash@example.com');
      const token = cookie.split('=')[1]!;
      const rows = await t.db
        .selectFrom('sessions')
        .select('id')
        .where('token_hash', '=', sha256(token))
        .execute();
      expect(rows).toHaveLength(1);
      const { rows: raw } = await sql<{ n: number }>`
        select count(*)::int as n from sessions where encode(token_hash, 'escape') like ${`%${token}%`}`.execute(
        t.db,
      );
      expect(raw[0]!.n).toBe(0);
    });

    it('works once: the same link again is a 400 and makes no session', async () => {
      await askLink('once@example.com').expect(202);
      const token = tokenOf(mail.sent[0]!.link);
      await useLink(token).expect(200);
      const again = await useLink(token).expect(400);
      expect(again.body).toEqual({ error: 'invalid_link' });
      expect(again.headers['set-cookie']).toBeUndefined();
    });

    it('refuses a link posted from another site (login CSRF) and leaves it unused', async () => {
      await askLink('csrf@example.com').expect(202);
      const token = tokenOf(mail.sent[0]!.link);
      await useLink(token, { Origin: 'https://evil.example' }).expect(403);
      await useLink(token).expect(200);
    });

    it('answers 400 to a made-up token', async () => {
      await useLink(`${'a'.repeat(22)}.${'b'.repeat(43)}`).expect(400);
      await useLink(42).expect(400);
    });
  });

  describe('the session', () => {
    it('GET /me gives the signed-in email; with no cookie or a made-up one, 401', async () => {
      const cookie = await signIn('me@example.com');
      expect((await me(cookie).expect(200)).body).toEqual({ email: 'me@example.com' });
      await me().expect(401);
      await me(`jobfily_session=${'x'.repeat(43)}`).expect(401);
      await me('jobfily_session=short').expect(401);
    });

    it('a browser keeps no copy of your own answers, so signing out on a shared computer leaves none behind', async () => {
      const cookie = await signIn('shared@example.com');
      // Any case: Express matches "/ME/profile" to the same route.
      for (const path of ['/me', '/me/profile', '/me/connections', '/ME/profile?x=1']) {
        const res = await request(app.getHttpServer()).get(path).set('Cookie', cookie).expect(200);
        expect(res.headers['cache-control'], path).toBe('no-store');
      }
    });

    it('logs out: POST /auth/logout revokes the session and clears the cookie', async () => {
      const cookie = await signIn('logout@example.com');
      const res = await http()
        .post('/auth/logout')
        .set('Cookie', cookie)
        .set('Origin', APP)
        .expect(204);
      expect(res.headers['set-cookie']).toEqual([
        'jobfily_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      ]);
      await me(cookie).expect(401);
    });

    it('refuses to log out from another site (403), and the session stays', async () => {
      const cookie = await signIn('stay@example.com');
      await http()
        .post('/auth/logout')
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .expect(403);
      await http().post('/auth/logout').set('Cookie', cookie).expect(403);
      await me(cookie).expect(200);
    });

    it('an expired session gets 401 and its cookie cleared', async () => {
      const cookie = await signIn('expired@example.com');
      await t.db
        .updateTable('sessions')
        .set({ expires_at: new Date(Date.now() - 1000) })
        .where('token_hash', '=', sha256(cookie.split('=')[1]!))
        .execute();
      const res = await me(cookie).expect(401);
      expect(res.headers['set-cookie']).toEqual([
        'jobfily_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      ]);
    });

    it('a request within the hour writes nothing to the session row (data rule 3)', async () => {
      const cookie = await signIn('quiet@example.com');
      const before = await t.db
        .selectFrom('sessions')
        .select(['last_seen_at', 'expires_at'])
        .where('token_hash', '=', sha256(cookie.split('=')[1]!))
        .executeTakeFirstOrThrow();
      await me(cookie).expect(200);
      await me(cookie).expect(200);
      const after = await t.db
        .selectFrom('sessions')
        .select(['last_seen_at', 'expires_at'])
        .where('token_hash', '=', sha256(cookie.split('=')[1]!))
        .executeTakeFirstOrThrow();
      expect(after).toEqual(before);
    });
  });

  describe("one user never reaches another's data (data rule 7, eval 13)", () => {
    it('lists only your own sessions, the current one marked', async () => {
      const ada = await signIn('ada.sessions@example.com');
      await signIn('ada.sessions@example.com');
      await signIn('grace.sessions@example.com');
      const { body } = await http().get('/me/sessions').set('Cookie', ada).expect(200);
      expect(body.sessions).toHaveLength(2);
      expect(body.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
      expect(Object.keys(body.sessions[0]).sort()).toEqual([
        'createdAt',
        'current',
        'expiresAt',
        'id',
        'lastSeenAt',
      ]);
    });

    it("user B revoking user A's session gets 404, exactly like a session that does not exist, and A stays signed in", async () => {
      const ada = await signIn('ada.b@example.com');
      const grace = await signIn('grace.b@example.com');
      const adaSession = (await http().get('/me/sessions').set('Cookie', ada).expect(200)).body
        .sessions[0].id;

      const theirs = await http()
        .delete(`/me/sessions/${adaSession}`)
        .set('Cookie', grace)
        .set('Origin', APP)
        .expect(404);
      const missing = await http()
        .delete('/me/sessions/6f1c1d2e-0000-4000-8000-000000000001')
        .set('Cookie', grace)
        .set('Origin', APP)
        .expect(404);
      expect(theirs.body).toEqual(missing.body);
      await http()
        .delete('/me/sessions/not-a-uuid')
        .set('Cookie', grace)
        .set('Origin', APP)
        .expect(404);
      await me(ada).expect(200);
    });

    it('revokes your own other session', async () => {
      const first = await signIn('two.devices@example.com');
      const second = await signIn('two.devices@example.com');
      const sessions = (await http().get('/me/sessions').set('Cookie', second).expect(200)).body
        .sessions as { id: string; current: boolean }[];
      const other = sessions.find((s) => !s.current)!;
      await http()
        .delete(`/me/sessions/${other.id}`)
        .set('Cookie', second)
        .set('Origin', APP)
        .expect(204);
      await me(first).expect(401);
      await me(second).expect(200);
    });

    it('the routes under /me need a session', async () => {
      await http().get('/me/sessions').expect(401);
      await http().delete('/me').set('Origin', APP).expect(401);
    });
  });

  describe('DELETE /me (data rule 1, eval 13)', () => {
    it('refuses a request from another site (403) and keeps the account', async () => {
      const cookie = await signIn('keep@example.com');
      await http()
        .delete('/me')
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .expect(403);
      await me(cookie).expect(200);
    });

    it("removes the user, and no row anywhere holds the user's id, email or a hash of the email", async () => {
      const email = 'delete.me@example.com';
      const cookie = await signIn(email);
      await signIn(email);
      await askLink(email).expect(202); // an unused link and a rate-limit window keyed by the email
      const { id } = await t.db
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirstOrThrow();
      const other = await signIn('other.user@example.com');
      // Rows in the shortlist's per-user tables too, for both users, through the routes.
      const [calder] = await storeTuneJobs(t.db, [
        {
          id: 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119',
          postedAt: null,
          firstSeen: new Date(),
        },
      ]);
      const jobId = calder!.jobId;
      for (const [c, owner] of [
        [cookie, email],
        [other, 'other.user@example.com'],
      ] as const) {
        await http()
          .put('/me/filters')
          .set('Cookie', c)
          .set('Origin', APP)
          .send({ roles: ['backend'] })
          .expect(200);
        await http()
          .post(`/me/jobs/${jobId}/hide`)
          .set('Cookie', c)
          .set('Origin', APP)
          .send({ reason: 'other', note: `hidden by ${owner}` })
          .expect(204);
        // The profile, with a request to be emailed when the field opens, and the CV (0014, 0016).
        await http()
          .patch('/me/profile')
          .set('Cookie', c)
          .set('Origin', APP)
          .send({
            field: 'finance',
            answers: { notes: `profile of ${owner}` },
            onboarded: true,
            notifyWhenFieldOpens: true,
          })
          .expect(200);
        await http()
          .put('/me/resume')
          .set('Cookie', c)
          .set('Origin', APP)
          .set('Content-Type', 'application/pdf')
          .set('X-File-Name', 'cv.pdf')
          .send(Buffer.from('%PDF-1.7\n%%EOF\n'))
          .expect(200);
      }
      // The tracker, the work history, the saved answers and an Autofill run (0017, 0018, 0019).
      for (const owner of [email, 'other.user@example.com']) {
        const user = sql`(select id from users where email = ${owner})`;
        const at = new Date();
        await sql`insert into applications (user_id, job_id, stage, saved_at, stage_changed_at)
          values (${user}, ${jobId}, 'saved', ${at}, ${at})`.execute(t.db);
        await sql`insert into work_histories (user_id, work, updated_at)
          values (${user}, ${JSON.stringify([{ company: owner }])}, ${at})`.execute(t.db);
        await sql`insert into saved_answers (user_id, question_key, question, answer, updated_at)
          values (${user}, 'email', 'Email', ${owner}, ${at})`.execute(t.db);
        await sql`insert into application_answers
            (user_id, job_id, question_key, question, answer, updated_at)
          values (${user}, ${jobId}, 'why us', 'Why us?', ${owner}, ${at})`.execute(t.db);
        await sql`insert into autofill_runs
            (user_id, job_id, state, filled, total, needs_you, started_at, updated_at)
          values (${user}, ${jobId}, 'filled', 1, 2, ${JSON.stringify([owner])}, ${at}, ${at})`.execute(
          t.db,
        );
      }
      // An assistant connected over MCP: a connection with its tokens, and a code not yet traded.
      await connectAssistant(cookie, true);
      await connectAssistant(cookie, false);
      await connectAssistant(other, true);
      // Every per-user table (data rule 7's list, which a test keeps equal to the tables with a user_id
      // column) holds a row of this user before the deletion, so a table added later is not searched
      // empty: its test data must be added here first.
      for (const [table, column] of Object.entries(USER_SCOPED_TABLES)) {
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n from ${sql.table(table)} where ${sql.ref(column)} = ${id}`.execute(
          t.db,
        );
        expect(rows[0]!.n, `${table} holds no row of the user to delete`).toBeGreaterThan(0);
      }

      const res = await http().delete('/me').set('Cookie', cookie).set('Origin', APP).expect(204);
      expect(res.headers['set-cookie']).toEqual([
        'jobfily_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      ]);
      await me(cookie).expect(401);
      await me(other).expect(200);

      // Every column of every table in every schema, read from the catalog, so a table added later is
      // searched too: user ids in uuid columns, the email in text columns, its SHA-256 in bytea ones.
      const { rows: columns } = await sql<{
        schema: string;
        table: string;
        column: string;
        type: string;
      }>`
        select c.table_schema as schema, c.table_name as table, c.column_name as column,
               c.data_type as type
        from information_schema.columns c
        join information_schema.tables t using (table_schema, table_name)
        where t.table_type = 'BASE TABLE'
          and c.table_schema not in ('pg_catalog', 'information_schema')
          and c.data_type in ('uuid', 'text', 'character varying', 'jsonb', 'json', 'bytea', 'ARRAY')`.execute(
        t.db,
      );
      expect(columns.some((c) => c.table === 'sessions' && c.column === 'user_id')).toBe(true);
      const found: string[] = [];
      for (const c of columns) {
        const ref = sql.raw(`"${c.schema}"."${c.table}"."${c.column}"`);
        const from = sql.raw(`"${c.schema}"."${c.table}"`);
        const match =
          c.type === 'bytea'
            ? sql`${ref} = ${sha256(email)}`
            : sql`${ref}::text ilike ${`%${email}%`} or ${ref}::text ilike ${`%${id}%`}`;
        const { rows } = await sql<{
          n: number;
        }>`select count(*)::int as n from ${from} where ${match}`.execute(t.db);
        if (rows[0]!.n > 0) found.push(`${c.schema}.${c.table}.${c.column}`);
      }
      expect(found).toEqual([]);
      // The other user's rows stay.
      await http().get('/me/filters').set('Cookie', other).expect(200);
      expect(
        (await http().get('/me/jobs/hidden').set('Cookie', other).expect(200)).body.jobs,
      ).toHaveLength(1);
      expect((await http().get('/me/profile').set('Cookie', other).expect(200)).body).toMatchObject(
        {
          field: 'finance',
          answers: { notes: 'profile of other.user@example.com' },
          resume: { fileName: 'cv.pdf' },
          notifyWhenFieldOpens: true,
        },
      );
    });
  });

  describe('client IP for the per-IP limit', () => {
    it('with TRUST_PROXY_HOPS unset, X-Forwarded-For is ignored, so a client cannot dodge the IP limit', async () => {
      const direct = await createApi(
        { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP },
        { identity: { mailSender: new MemoryMail() } },
      );
      await direct.init();
      try {
        const ask = (i: number) =>
          request(direct.getHttpServer())
            .post('/auth/email/start')
            .set('Origin', APP)
            .set('X-Forwarded-For', `203.0.113.${i}`)
            .send({ email: `spoof${i}@example.com` });
        for (let i = 0; i < 30; i++) await ask(i).expect(202);
        await ask(30).expect(429);
      } finally {
        await direct.close();
      }
    });
  });

  describe('over https', () => {
    it('the session cookie takes the __Host- prefix and Secure', async () => {
      const secure = await createApi(
        {
          DATABASE_URL: t.url,
          NODE_ENV: 'test',
          PUBLIC_BASE_URL: 'https://app.example.com',
          TRUST_PROXY_HOPS: '1',
        },
        { identity: { mailSender: mail } },
      );
      await secure.init();
      try {
        const origin = { Origin: 'https://app.example.com' };
        await request(secure.getHttpServer())
          .post('/auth/email/start')
          .set(origin)
          .set('X-Forwarded-For', from())
          .send({ email: 'secure@example.com' })
          .expect(202);
        const res = await request(secure.getHttpServer())
          .post('/auth/email/verify')
          .set(origin)
          .send({ token: tokenOf(mail.sent.at(-1)!.link) })
          .expect(200);
        expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(
          /^__Host-jobfily_session=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/,
        );
      } finally {
        await secure.close();
      }
    });
  });

  describe('start-up', () => {
    it('in production with no mail sender the api refuses to start, naming MAIL_SENDER', async () => {
      const start = createApi({
        DATABASE_URL: t.url,
        NODE_ENV: 'production',
        PUBLIC_BASE_URL: 'https://app.example.com',
      });
      await expect(start).rejects.toThrow(ConfigError);
      await expect(
        createApi({
          DATABASE_URL: t.url,
          NODE_ENV: 'production',
          PUBLIC_BASE_URL: 'https://app.example.com',
        }),
      ).rejects.toThrow(/MAIL_SENDER/);
    });

    it('the worker does not need the sign-in settings', async () => {
      const worker = await createWorker({ DATABASE_URL: t.url, NODE_ENV: 'production' });
      await worker.close();
    });
  });
});
