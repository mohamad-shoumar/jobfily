import type { INestApplication } from '@nestjs/common';
import { Application, ApplicationsResponse, MyShortlistResponse } from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';

// The tracker through the real NestJS app on real Postgres: real tune postings as the catalog,
// made-up users signed in by email link. The only stand-in is the mail provider.
const APP = 'http://127.0.0.1:5173';
const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119'; // backend, no level
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1'; // backend, Junior

describe('the tracker: /me/applications', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  let mail: MemoryMail;
  let calder: string;
  let masterborn: string;
  let n = 0;

  beforeAll(async () => {
    t = await createTestDatabase();
    [calder, masterborn] = (
      await storeTuneJobs(
        t.db,
        [CALDER, MASTERBORN].map((id) => ({ id, postedAt: recent(1), firstSeen: recent(1) })),
      )
    ).map((j) => j.jobId) as [string, string];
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

  const http = () => request(app.getHttpServer());

  /** Signs a new made-up user in by email link; the session cookie, as "name=value". */
  async function newUser(): Promise<string> {
    const email = `user${++n}@example.com`;
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .set('X-Forwarded-For', `198.51.100.${n}`)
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

  const as = (cookie: string) => {
    const from = (r: request.Test) => r.set('Cookie', cookie).set('Origin', APP);
    return {
      list: async () =>
        ApplicationsResponse.parse((await from(http().get('/me/applications')).expect(200)).body)
          .applications,
      save: (id: string) => from(http().put(`/me/applications/${id}`)),
      move: (id: string, body: object) => from(http().patch(`/me/applications/${id}`)).send(body),
      remove: (id: string) => from(http().delete(`/me/applications/${id}`)),
      hide: (id: string) => from(http().post(`/me/jobs/${id}/hide`)).send({}),
      unhide: (id: string) => from(http().delete(`/me/jobs/${id}/hide`)),
      shortlist: async () =>
        MyShortlistResponse.parse(
          (await from(http().get('/me/shortlist?roles=backend')).expect(200)).body,
        ).jobs,
    };
  };

  let cookie: string;
  let me: ReturnType<typeof as>;
  beforeEach(async () => {
    cookie = await newUser();
    me = as(cookie);
  });

  it('every route needs a session (401) and every change the app’s own origin (403)', async () => {
    await http().get('/me/applications').expect(401);
    await http().put(`/me/applications/${calder}`).set('Origin', APP).expect(401);
    await http().patch(`/me/applications/${calder}`).set('Origin', APP).send({}).expect(401);
    await http().delete(`/me/applications/${calder}`).set('Origin', APP).expect(401);
    for (const change of [
      http().put(`/me/applications/${calder}`),
      http().patch(`/me/applications/${calder}`),
      http().delete(`/me/applications/${calder}`),
    ])
      await change.set('Cookie', cookie).set('Origin', 'https://evil.example').expect(403);
    expect(await me.list()).toEqual([]);
  });

  it('PUT saves a job as a card, twice the same; GET lists it; DELETE removes it', async () => {
    const card = Application.parse((await me.save(calder).expect(200)).body);
    expect(card).toMatchObject({ jobId: calder, stage: 'saved', appliedAt: null, keptAnswers: 0 });
    expect((await me.save(calder).expect(200)).body).toEqual(card);
    expect(await me.list()).toEqual([card]);
    await me.remove(calder).expect(204);
    expect(await me.list()).toEqual([]);
    expect((await me.remove(calder).expect(404)).body).toEqual({ error: 'not_found' });
  });

  it('DELETE ?stage=saved removes a card only while it is still saved (409 moved), so an old page never drops one past it', async () => {
    await me.save(calder).expect(200);
    await me.move(calder, { stage: 'applied' }).expect(200);
    expect((await me.remove(`${calder}?stage=saved`).expect(409)).body).toEqual({ error: 'moved' });
    expect((await me.list()).map((c) => c.stage)).toEqual(['applied']);
    await me.remove(`${calder}?stage=ghosted`).expect(400);
    await me.remove(`${masterborn}?stage=saved`).expect(404);
    await me.remove(`${calder}?stage=applied`).expect(204);
    expect(await me.list()).toEqual([]);
  });

  it('PATCH moves the card; applied from the web app is the user saying so', async () => {
    await me.save(calder).expect(200);
    const applied = Application.parse(
      (await me.move(calder, { stage: 'applied', appliedHow: 'extension' }).expect(200)).body,
    );
    expect(applied).toMatchObject({ stage: 'applied', appliedHow: 'by_hand' });
    expect(applied.appliedAt).toBe(applied.stageChangedAt);
    const closed = await me.move(calder, { stage: 'closed', closedReason: 'job_closed' });
    expect(Application.parse(closed.body)).toMatchObject({
      stage: 'closed',
      closedReason: 'job_closed',
      appliedAt: applied.appliedAt,
    });
  });

  it('PATCH refuses a stage it does not know, or a reason on a card that is not closed (400)', async () => {
    await me.save(calder).expect(200);
    expect((await me.move(calder, { stage: 'ghosted' }).expect(400)).body.problems[0]).toMatch(
      /^stage: /,
    );
    expect(
      (await me.move(calder, { stage: 'applied', closedReason: 'no_reply' }).expect(400)).body
        .problems,
    ).toEqual(['closedReason: only a closed card has a reason']);
    expect((await me.list())[0]!.stage).toBe('saved');
  });

  it('a job that does not exist, or an id that is not one, is 404; so is moving a job with no card', async () => {
    for (const id of ['999999999', 'abc', '0', '99999999999999999999']) {
      expect((await me.save(id).expect(404)).body, id).toEqual({ error: 'not_found' });
      await me.move(id, { stage: 'applied' }).expect(404);
      await me.remove(id).expect(404);
    }
    await me.move(calder, { stage: 'applied' }).expect(404);
    expect(await me.list()).toEqual([]);
  });

  it('a hidden job is refused (409 hidden); hiding a saved job takes its card off, showing it again brings it back', async () => {
    await me.save(calder).expect(200);
    await me.hide(calder).expect(204);
    expect(await me.list()).toEqual([]);
    expect((await me.save(calder).expect(409)).body).toEqual({ error: 'hidden' });
    await me.unhide(calder).expect(204);
    expect(await me.list()).toMatchObject([{ jobId: calder, stage: 'saved' }]);
  });

  it("eval 13: user B never sees, moves or removes user A's card: 404, as for a card that is not there", async () => {
    await me.save(calder).expect(200);
    const b = as(await newUser());
    expect(await b.list()).toEqual([]);
    expect((await b.move(calder, { stage: 'rejected' }).expect(404)).body).toEqual({
      error: 'not_found',
    });
    expect((await b.remove(calder).expect(404)).body).toEqual({ error: 'not_found' });
    await b.save(calder).expect(200);
    await b.move(calder, { stage: 'offer' }).expect(200);
    expect((await me.list()).map((c) => c.stage)).toEqual(['saved']);
  });

  describe('the shortlist says where each job stands', () => {
    it('GET /me/shortlist gives a job’s stage and kept answers when the user has a card, and neither when not', async () => {
      await me.save(calder).expect(200);
      const jobs = await me.shortlist();
      expect(jobs.find((j) => j.id === calder)).toMatchObject({ stage: 'saved', keptAnswers: 0 });
      expect(jobs.find((j) => j.id === masterborn)).not.toHaveProperty('keptAnswers');
      const stageOf = async (jobId: string) =>
        (await me.shortlist()).find((j) => j.id === jobId)!.stage;
      expect(await stageOf(calder)).toBe('saved');
      expect(await stageOf(masterborn)).toBeUndefined();
      await me.move(calder, { stage: 'applied' }).expect(200);
      expect(await stageOf(calder)).toBe('applied');
      const b = as(await newUser());
      expect((await b.shortlist()).every((j) => j.stage === undefined)).toBe(true);
    });

    it('the public GET /shortlist never carries a stage, even with a session cookie', async () => {
      await me.save(calder).expect(200);
      const { body } = await http()
        .get('/shortlist?roles=backend')
        .set('Cookie', cookie)
        .expect(200);
      expect((body as { jobs: object[] }).jobs.length).toBeGreaterThan(0);
      expect(JSON.stringify(body)).not.toContain('"stage"');
    });
  });
});
