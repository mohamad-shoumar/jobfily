import type { INestApplication } from '@nestjs/common';
import { MeResponse, OwnerStatsResponse } from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';

// The site stats through the real NestJS app on real Postgres, with made-up users signed in by email
// link. The only stand-in is the mail provider. Exact windows are checked in the repository's spec.
const APP = 'http://127.0.0.1:5173';
const OWNER = 'owner@example.com';
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';

describe('the site stats: GET /owner/stats, for the owners only', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  let mail: MemoryMail;
  let owner: string;
  let someone: string;
  let ids: string[];
  let n = 0;

  const http = () => request(app.getHttpServer());

  /** Signs a made-up user in by email link; their session cookie, as "name=value". */
  async function signIn(email: string): Promise<string> {
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .set('X-Forwarded-For', `198.51.100.${++n}`)
      .send({ email })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
    const res = await http()
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    mail = new MemoryMail();
    app = await createApi(
      {
        DATABASE_URL: t.url,
        NODE_ENV: 'test',
        PUBLIC_BASE_URL: APP,
        TRUST_PROXY_HOPS: '1',
        OWNER_EMAILS: ` ${OWNER.toUpperCase()} , other-owner@example.com`,
      },
      { identity: { mailSender: mail } },
    );
    await app.init();
    owner = await signIn(OWNER);
    someone = await signIn('sam@example.com');
    const [job] = await storeTuneJobs(t.db, [
      { id: CALDER, postedAt: new Date(), firstSeen: new Date() },
    ]);
    const users = await t.db.selectFrom('users').select('id').execute();
    ids = users.map((u) => u.id);
    const { id: sam } = await t.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', 'sam@example.com')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('applications')
      .values({
        user_id: sam,
        job_id: job!.jobId,
        stage: 'applied',
        saved_at: new Date(Date.now() - 60_000),
        applied_at: new Date(),
        applied_how: 'by_hand',
        stage_changed_at: new Date(),
      })
      .execute();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  /** What the api answers for a path it does not have: the page must look the same to anyone else. */
  const unknownPage = async (cookie?: string) => {
    const req = http().get('/owner/nothing-here');
    const res = await (cookie ? req.set('Cookie', cookie) : req);
    expect(res.status).toBe(404);
    return res;
  };

  /** The unknown page's answer, as it would read for /owner/stats. */
  const asIfUnknown = (body: Record<string, unknown>) => ({
    ...body,
    message: String(body.message).replace('/owner/nothing-here', '/owner/stats'),
  });

  it('an owner sees the counts of the whole site', async () => {
    const res = await http().get('/owner/stats').set('Cookie', owner).expect(200);
    const stats = OwnerStatsResponse.parse(res.body);
    expect(stats.signUps).toMatchObject({ total: 2, last7Days: 2, last30Days: 2 });
    expect(stats.signUps.perDay.reduce((sum, d) => sum + d.count, 0)).toBe(2);
    expect(stats.applicationsByStage.applied).toBe(1);
    expect(stats.openJobs).toBe(1);
    expect(stats.autofill.total).toBe(0);
    // Not cached by the browser, as no page of a person's own is.
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('the counts name no one: no email, no user id', async () => {
    const text = JSON.stringify((await http().get('/owner/stats').set('Cookie', owner)).body);
    for (const secret of [OWNER, 'sam@example.com', ...ids]) expect(text).not.toContain(secret);
  });

  it('a signed-in user who is not an owner gets the same 404 as a page that does not exist', async () => {
    const res = await http().get('/owner/stats').set('Cookie', someone);
    const unknown = await unknownPage(someone);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(asIfUnknown(unknown.body));
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('signed out, or with a session that is no longer live, it is the same 404, and the cookie is left alone', async () => {
    const unknown = await unknownPage();
    // An owner's real session, ended by logging out: SessionGuard would answer 401 and clear it.
    const ended = await signIn(OWNER);
    await http().post('/auth/logout').set('Origin', APP).set('Cookie', ended).expect(204);
    for (const cookie of [undefined, 'jobfily_session=not-a-session', ended, 'other=1']) {
      const req = http().get('/owner/stats');
      const res = await (cookie ? req.set('Cookie', cookie) : req);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(asIfUnknown(unknown.body));
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('GET /me says owner: true to an owner only; to anyone else the field is not there at all', async () => {
    const mine = await http().get('/me').set('Cookie', owner).expect(200);
    expect(MeResponse.parse(mine.body)).toEqual({ email: OWNER, owner: true });
    const theirs = await http().get('/me').set('Cookie', someone).expect(200);
    expect(theirs.body).toEqual({ email: 'sam@example.com' });
  });

  it('signing in by email link answers owner: true to an owner too, so the app knows at once', async () => {
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .set('X-Forwarded-For', '198.51.100.200')
      .send({ email: OWNER })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
    const res = await http()
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    expect(res.body).toEqual({ email: OWNER, owner: true });
  });
});
