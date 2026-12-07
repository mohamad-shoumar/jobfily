import type { INestApplication } from '@nestjs/common';
import {
  HiddenJobsResponse,
  MyShortlistResponse,
  SavedFiltersResponse,
  ShortlistResponse,
} from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';

// The signed-in shortlist through the real NestJS app on real Postgres: real tune postings
// (evals/tagger/tune.json) as the catalog, made-up users signed in by email link. The only stand-in
// is the mail provider (an outside service).
const APP = 'http://127.0.0.1:5173';
const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119'; // backend, no level
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22'; // backend, Senior
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1'; // backend, Junior
const BUZZ = 'greenhouse:buzzsolutions:5480960008'; // backend, senior
const SUPABASE = 'ashby:supabase:f6035bf8-4f44-4425-9944-d5509a3c8652'; // devops

describe(
  'the signed-in shortlist: GET/PUT /me/filters, /me/shortlist, "not for me"',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let app: INestApplication;
    let mail: MemoryMail;
    let job: Record<string, string>;
    let tuneOf: Map<string, string>;
    let ip = 1;
    let n = 0;

    beforeAll(async () => {
      t = await createTestDatabase();
      const tune = [CALDER, SURFSHARK, MASTERBORN, BUZZ, SUPABASE];
      const stored = await storeTuneJobs(
        t.db,
        tune.map((id, i) => ({ id, postedAt: recent(i + 1), firstSeen: recent(i + 1) })),
      );
      job = Object.fromEntries(tune.map((id, i) => [id, stored[i]!.jobId]));
      tuneOf = new Map(tune.map((id, i) => [stored[i]!.jobId, id]));
      await new KyselyTitleWordWeights(t.db).refresh(new Date());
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
      ip++;
    });

    const http = () => request(app.getHttpServer());

    /** Signs a new made-up user in by email link; the session cookie, as "name=value". */
    async function newUser(): Promise<string> {
      const email = `user${++n}@example.com`;
      await http()
        .post('/auth/email/start')
        .set('Origin', APP)
        .set('X-Forwarded-For', `198.51.100.${ip}`)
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

    const as = (cookie: string) => ({
      getFilters: () => http().get('/me/filters').set('Cookie', cookie),
      putFilters: (body: unknown) =>
        http()
          .put('/me/filters')
          .set('Cookie', cookie)
          .set('Origin', APP)
          .send(body as object),
      shortlist: (query = '') => http().get(`/me/shortlist${query}`).set('Cookie', cookie),
      // The web app sends an empty JSON object: hiding takes no fields.
      hide: (id: string, body: unknown = {}) =>
        http()
          .post(`/me/jobs/${id}/hide`)
          .set('Cookie', cookie)
          .set('Origin', APP)
          .send(body as object),
      unhide: (id: string) =>
        http().delete(`/me/jobs/${id}/hide`).set('Cookie', cookie).set('Origin', APP),
      hidden: () => http().get('/me/jobs/hidden').set('Cookie', cookie),
    });

    const tuneIds = (body: unknown) =>
      MyShortlistResponse.parse(body)
        .jobs.map((j) => tuneOf.get(j.id))
        .sort();

    it('every route needs a session (401)', async () => {
      await http().get('/me/filters').expect(401);
      await http()
        .put('/me/filters')
        .set('Origin', APP)
        .send({ roles: ['backend'] })
        .expect(401);
      await http().get('/me/shortlist?roles=backend').expect(401);
      await http().post(`/me/jobs/${job[CALDER]}/hide`).set('Origin', APP).send({}).expect(401);
      await http().delete(`/me/jobs/${job[CALDER]}/hide`).set('Origin', APP).expect(401);
      await http().get('/me/jobs/hidden').expect(401);
    });

    describe('saved filters', () => {
      it('a user who saved none gets 404, which the web app reads as "onboard first"', async () => {
        const me = as(await newUser());
        expect((await me.getFilters().expect(404)).body).toEqual({ error: 'not_found' });
      });

      it('PUT saves them under the skill registry names; GET reads them back', async () => {
        const me = as(await newUser());
        const put = await me
          .putFilters({
            roles: ['backend'],
            countries: ['de'],
            skills: ['Golang', 'Postgres'],
            remote: true,
          })
          .expect(200);
        const saved = SavedFiltersResponse.parse(put.body);
        expect(saved).toMatchObject({
          roles: ['backend'],
          levels: [],
          countries: ['DE'],
          remote: true,
          arrangements: [],
          skills: ['go', 'postgresql'],
          postedWithinDays: null,
        });
        expect(SavedFiltersResponse.parse((await me.getFilters().expect(200)).body)).toEqual(saved);
      });

      it('refuses a bad body with 400 naming each field, and an unknown skill by name; nothing is saved', async () => {
        const me = as(await newUser());
        const bad = await me.putFilters({ roles: [], levels: ['principal'] }).expect(400);
        expect(bad.body.problems).toEqual([
          'roles: pick at least one role (data rule 8)',
          expect.stringMatching(/^levels\.0: /),
        ]);
        const skill = await me
          .putFilters({ roles: ['backend'], skills: ['go', 'cobol-on-cogs'] })
          .expect(400);
        expect(skill.body.problems).toEqual(['skills: not in the skill registry: cobol-on-cogs']);
        await me.getFilters().expect(404);
      });

      it('refuses a change from another site (403, CSRF) and keeps what was saved', async () => {
        const cookie = await newUser();
        await as(cookie)
          .putFilters({ roles: ['backend'] })
          .expect(200);
        await http()
          .put('/me/filters')
          .set('Cookie', cookie)
          .set('Origin', 'https://evil.example')
          .send({ roles: ['data'] })
          .expect(403);
        expect((await as(cookie).getFilters().expect(200)).body.roles).toEqual(['backend']);
      });
    });

    describe('GET /me/shortlist', () => {
      it('reads the saved filters and says which it applied', async () => {
        const me = as(await newUser());
        await me.putFilters({ roles: ['backend'], levels: ['entry'] }).expect(200);
        const res = await me.shortlist().expect(200);
        expect(tuneIds(res.body)).toEqual([CALDER, MASTERBORN].sort());
        const body = MyShortlistResponse.parse(res.body);
        expect(body.filters).toMatchObject({
          roles: ['backend'],
          levels: ['entry'],
          postedWithinDays: 30,
        });
        expect(body.retiredSkills).toEqual([]);
      });

      it('a filter in the query overrides the saved one for that request only', async () => {
        const me = as(await newUser());
        await me.putFilters({ roles: ['backend'], levels: ['entry'] }).expect(200);
        expect(tuneIds((await me.shortlist('?levels=senior').expect(200)).body)).toEqual(
          [CALDER, SURFSHARK, BUZZ].sort(),
        );
        expect(
          tuneIds((await me.shortlist('?roles=devops_platform_sre&levels=').expect(200)).body),
        ).toEqual([SUPABASE]);
        expect((await me.getFilters().expect(200)).body.levels).toEqual(['entry']);
      });

      it('with nothing saved, the query must name a role (data rule 8)', async () => {
        const me = as(await newUser());
        expect((await me.shortlist().expect(400)).body.problems).toEqual([
          'roles: pick at least one role (data rule 8)',
        ]);
        expect(
          tuneIds((await me.shortlist('?roles=devops_platform_sre').expect(200)).body),
        ).toEqual([SUPABASE]);
      });

      it('a bad override is a 400 naming it', async () => {
        const me = as(await newUser());
        await me.putFilters({ roles: ['backend'] }).expect(200);
        const res = await me.shortlist('?levels=principal').expect(400);
        expect(res.body.problems[0]).toMatch(/^levels\.0: /);
        const skill = await me.shortlist('?skills=cobol-on-cogs').expect(400);
        expect(skill.body.problems).toEqual(['skills: not in the skill registry: cobol-on-cogs']);
      });
    });

    describe('"not for me"', () => {
      it('a hidden job leaves the shortlist and stays gone on every later request; undo brings it back', async () => {
        const me = as(await newUser());
        await me.putFilters({ roles: ['backend'], levels: ['entry'] }).expect(200);
        await me.hide(job[MASTERBORN]!).expect(204);
        expect(tuneIds((await me.shortlist().expect(200)).body)).toEqual([CALDER]);
        expect(tuneIds((await me.shortlist().expect(200)).body)).toEqual([CALDER]);
        expect(tuneIds((await me.shortlist('?levels=').expect(200)).body)).not.toContain(
          MASTERBORN,
        );

        const hidden = HiddenJobsResponse.parse((await me.hidden().expect(200)).body);
        expect(hidden.jobs).toEqual([
          {
            id: job[MASTERBORN],
            title: expect.any(String),
            company: expect.any(String),
            hiddenAt: expect.any(String),
          },
        ]);

        await me.unhide(job[MASTERBORN]!).expect(204);
        expect(tuneIds((await me.shortlist().expect(200)).body)).toEqual(
          [CALDER, MASTERBORN].sort(),
        );
        expect(HiddenJobsResponse.parse((await me.hidden().expect(200)).body).jobs).toEqual([]);
      });

      it('hiding twice is fine: the job keeps when it was first hidden', async () => {
        const me = as(await newUser());
        await me.hide(job[CALDER]!).expect(204);
        const [first] = HiddenJobsResponse.parse((await me.hidden().expect(200)).body).jobs;
        await me.hide(job[CALDER]!).expect(204);
        expect(HiddenJobsResponse.parse((await me.hidden().expect(200)).body).jobs).toEqual([
          first,
        ]);
      });

      it('an older client that still sends a reason and a note is answered 204; neither is kept or listed', async () => {
        const me = as(await newUser());
        await me
          .hide(job[CALDER]!, { reason: 'company', note: 'A note no one stores' })
          .expect(204);
        await me.hide(job[SURFSHARK]!, { reason: 'boring' }).expect(204);
        const res = await me.hidden().expect(200);
        expect(
          (res.body as { jobs: Record<string, unknown>[] }).jobs.map((j) => Object.keys(j).sort()),
        ).toEqual([
          ['company', 'hiddenAt', 'id', 'title'],
          ['company', 'hiddenAt', 'id', 'title'],
        ]);
        expect(JSON.stringify(res.body)).not.toContain('A note no one stores');
      });

      it('a request with no body at all hides the job too', async () => {
        const cookie = await newUser();
        await http()
          .post(`/me/jobs/${job[CALDER]}/hide`)
          .set('Cookie', cookie)
          .set('Origin', APP)
          .expect(204);
        expect(
          HiddenJobsResponse.parse((await as(cookie).hidden().expect(200)).body).jobs,
        ).toHaveLength(1);
      });

      it('a job that does not exist, or an id that is not one, is 404 alike, and nothing is hidden', async () => {
        const me = as(await newUser());
        const missing = await me.hide('999999999').expect(404);
        expect(missing.body).toEqual({ error: 'not_found' });
        for (const id of ['abc', '0', '-1', '99999999999999999999']) {
          expect((await me.hide(id).expect(404)).body, id).toEqual(missing.body);
          expect((await me.unhide(id).expect(404)).body, id).toEqual(missing.body);
        }
        expect(HiddenJobsResponse.parse((await me.hidden().expect(200)).body).jobs).toEqual([]);
      });

      it('refuses a hide or an undo from another site (403, CSRF)', async () => {
        const cookie = await newUser();
        await http()
          .post(`/me/jobs/${job[CALDER]}/hide`)
          .set('Cookie', cookie)
          .set('Origin', 'https://evil.example')
          .send({})
          .expect(403);
        await as(cookie).hide(job[CALDER]!).expect(204);
        await http().delete(`/me/jobs/${job[CALDER]}/hide`).set('Cookie', cookie).expect(403);
        expect(
          HiddenJobsResponse.parse((await as(cookie).hidden().expect(200)).body).jobs,
        ).toHaveLength(1);
      });
    });

    describe("eval 13: user B never reads, changes or acts on user A's filters or hidden jobs", () => {
      let a: ReturnType<typeof as>;
      let b: ReturnType<typeof as>;
      let aCookie: string;
      let bCookie: string;

      beforeEach(async () => {
        aCookie = await newUser();
        bCookie = await newUser();
        a = as(aCookie);
        b = as(bCookie);
        await a.putFilters({ roles: ['backend'], levels: ['entry'], skills: ['go'] }).expect(200);
        await a.hide(job[CALDER]!).expect(204);
      });

      it("B cannot read A's filters: B has none (404), the same answer as any user with none", async () => {
        const res = await b.getFilters().expect(404);
        expect(res.body).toEqual({ error: 'not_found' });
        expect(JSON.stringify(res.body)).not.toContain('entry');
      });

      it("B cannot change A's filters: a user id in the body or the query is ignored", async () => {
        const aId = await t.db
          .selectFrom('saved_filters')
          .select('user_id')
          .executeTakeFirstOrThrow()
          .then((r) => r.user_id);
        await b.putFilters({ roles: ['data'], userId: aId, user_id: aId }).expect(200);
        expect((await b.getFilters().expect(200)).body.roles).toEqual(['data']);
        await http()
          .put(`/me/filters?userId=${aId}`)
          .set('Cookie', bCookie)
          .set('Origin', APP)
          .send({ roles: ['mobile'] })
          .expect(200);
        expect((await a.getFilters().expect(200)).body.roles).toEqual(['backend']);
        expect((await b.getFilters().expect(200)).body.roles).toEqual(['mobile']);
      });

      it("B cannot read A's hidden jobs, and B's shortlist still shows the job A hid", async () => {
        expect(HiddenJobsResponse.parse((await b.hidden().expect(200)).body).jobs).toEqual([]);
        expect(
          tuneIds((await b.shortlist('?roles=backend&levels=entry').expect(200)).body),
        ).toEqual([CALDER, MASTERBORN].sort());
        expect(tuneIds((await a.shortlist().expect(200)).body)).toEqual([MASTERBORN]);
      });

      it("B cannot undo A's hide: 404, the same as for a job never hidden, and A's stays hidden", async () => {
        const theirs = await b.unhide(job[CALDER]!).expect(404);
        const never = await b.unhide(job[SURFSHARK]!).expect(404);
        expect(theirs.body).toEqual(never.body);
        expect(HiddenJobsResponse.parse((await a.hidden().expect(200)).body).jobs).toHaveLength(1);
      });

      it("B cannot hide on A's behalf: B's hide is B's alone, whatever user id it names", async () => {
        const aId = (
          await t.db.selectFrom('saved_filters').select('user_id').executeTakeFirstOrThrow()
        ).user_id;
        await b.hide(job[MASTERBORN]!, { userId: aId, user_id: aId }).expect(204);
        expect(tuneIds((await a.shortlist().expect(200)).body)).toEqual([MASTERBORN]);
        expect(
          HiddenJobsResponse.parse((await a.hidden().expect(200)).body).jobs.map((j) => j.id),
        ).toEqual([job[CALDER]]);
      });

      it("the anonymous GET /shortlist, sent with A's cookie, takes none of A's filters or hidden jobs", async () => {
        const noRole = await http().get('/shortlist').set('Cookie', aCookie).expect(400);
        expect(noRole.body.problems).toEqual(['roles: pick at least one role (data rule 8)']);
        const res = await http()
          .get('/shortlist?roles=backend&levels=entry')
          .set('Cookie', aCookie)
          .expect(200);
        expect(
          ShortlistResponse.parse(res.body)
            .jobs.map((j) => tuneOf.get(j.id))
            .sort(),
        ).toEqual([CALDER, MASTERBORN].sort());
      });
    });
  },
);
