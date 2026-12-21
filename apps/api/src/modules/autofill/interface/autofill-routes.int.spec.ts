import { Logger } from '@nestjs/common';
import {
  AutofillPlan,
  AutofillRun,
  EXTENSION_ID,
  type FormQuestion,
  questionKey,
  SaveAnswersResponse,
} from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Connected,
  connectAssistant,
  connectExtension,
} from '../../../testing/connect-client.js';
import { APP, type SignedInApi, signedInApi } from '../../../testing/signed-in-api.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { MCP_LIMITS, windowStart } from '../../mcp/domain/limits.js';
import { sha256 } from '../../mcp/domain/hash.js';
import { GetFormQuestions } from '../application/form-questions.js';

// The extension's routes through the real NestJS app on real Postgres: real tune postings, made-up
// users, and tokens from the real OAuth flow.
const EXTENSION = `chrome-extension://${EXTENSION_ID}`;
/** The id the Chrome Web Store gave the extension, as a deploy names it (VITE_EXTENSION_STORE_ID). */
const STORE_ID = 'abcdefghijklmnopabcdefghijklmnop';
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const STRIPE = 'greenhouse:stripe:8243615';
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1';
const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);

const VISA: FormQuestion = {
  question: 'Will you need a visa?',
  kind: 'yes_no',
  required: true,
  options: ['Yes', 'No'],
};
/** The first report of a fill. */
const FILLING = { state: 'filling', filled: 0, total: 0, needsYou: [], failure: null };
const PDF = Buffer.from('%PDF-1.4\nmade-up CV\n%%EOF');

interface User {
  cookie: string;
  id: string;
  extension: Connected;
}

describe('what the extension may ask the api: /autofill', { timeout: 120_000 }, () => {
  let api: SignedInApi;
  let calder: string;
  let stripe: string;
  let closed: string;
  let sam: User;
  let alex: User;

  const newUser = async (): Promise<User> => {
    const user = await api.newUser();
    return { ...user, extension: await connectExtension(api, user.cookie) };
  };

  beforeAll(async () => {
    api = await signedInApi({ VITE_EXTENSION_STORE_ID: STORE_ID });
    const stored = await storeTuneJobs(api.t.db, [
      { id: CALDER, postedAt: recent(1), firstSeen: recent(1) },
      {
        id: STRIPE,
        postedAt: recent(9),
        firstSeen: recent(9),
        reposts: [
          { postedAt: recent(2), firstSeen: recent(2) },
          { postedAt: recent(1), firstSeen: recent(1), closed: true },
        ],
      },
      {
        id: MASTERBORN,
        postedAt: recent(9),
        firstSeen: recent(9),
        status: 'closed',
        reposts: [{ postedAt: recent(3), firstSeen: recent(3), closed: true }],
      },
    ]);
    [calder, stripe, closed] = stored.map((j) => j.jobId) as [string, string, string];
  });
  afterAll(async () => {
    await api?.close();
  });
  beforeEach(async () => {
    [sam, alex] = [await newUser(), await newUser()];
  });

  type Method = 'get' | 'post' | 'put';
  /** A request of the extension's service worker, with this user's token. */
  const asExtension = (user: User, method: Method, path: string) => {
    const http = request(api.app.getHttpServer());
    return http[method](path)
      .set('Origin', EXTENSION)
      .set('Authorization', `Bearer ${user.extension.accessToken}`);
  };
  const report = (user: User, jobId: string, body: object = FILLING) =>
    asExtension(user, 'put', `/autofill/jobs/${jobId}/run`).send(body);
  const cards = async (user: User) =>
    (await api.as(user.cookie)('get', '/me/applications').expect(200)).body.applications as {
      jobId: string;
      stage: string;
      appliedHow: string | null;
      appliedAt: string | null;
      autofill: { state: string; startedAt: string } | null;
      keptAnswers: number;
    }[];

  describe('GET /autofill/jobs/:jobId: all it needs to fill one form', () => {
    const plan = async (user: User, jobId: string) =>
      AutofillPlan.parse(
        (await asExtension(user, 'get', `/autofill/jobs/${jobId}`).expect(200)).body,
      );

    it('a new user gets the job and their email, and blanks for the rest', async () => {
      const got = await plan(sam, calder);
      expect(got).toMatchObject({
        job: {
          id: calder,
          status: 'open',
          ats: 'ashby',
          boardSlug: 'calder',
          externalId: 'def536e4-8ac4-42c9-be4a-a415af316119',
        },
        answers: {},
        workHistory: { work: [], education: [] },
        savedAnswers: [],
        jobAnswers: [],
        resume: null,
      });
      expect(got.job.url).toContain('def536e4-8ac4-42c9-be4a-a415af316119');
      expect(got.job.company).toBe('calder');
      expect(got.email).toMatch(/^user\d+@example\.com$/);
    });

    it("has the user's own answers, work history, saved answers and CV name, and no one else's", async () => {
      const as = api.as(sam.cookie);
      await as('patch', '/me/profile')
        .send({ answers: { citizenships: ['LB'] } })
        .expect(200);
      await as('put', '/me/work-history')
        .send({
          work: [
            {
              company: 'Example Labs',
              title: 'Engineer',
              start: '2024-01',
              current: true,
            },
          ],
          education: [],
        })
        .expect(200);
      await as('put', '/me/answers')
        .send({ question: 'Notice period', answer: 'One month' })
        .expect(200);
      await as('put', '/me/resume')
        .set('Content-Type', 'application/pdf')
        .set('X-File-Name', 'sam.pdf')
        .send(PDF)
        .expect(200);
      await asExtension(sam, 'post', `/autofill/jobs/${calder}/answers`)
        .send({ forAllJobs: [], forThisJob: [{ question: 'Why us?', answer: 'The product.' }] })
        .expect(200);

      const mine = await plan(sam, calder);
      expect(mine.answers).toEqual({ citizenships: ['LB'] });
      expect(mine.workHistory.work).toMatchObject([{ company: 'Example Labs' }]);
      expect(mine.savedAnswers).toMatchObject([{ question: 'Notice period', answer: 'One month' }]);
      expect(mine.jobAnswers).toMatchObject([{ question: 'Why us?' }]);
      expect(mine.resume).toEqual({ fileName: 'sam.pdf', sizeBytes: PDF.length });
      // An answer for one job is not in another job's plan.
      expect((await plan(sam, stripe)).jobAnswers).toEqual([]);

      expect(await plan(alex, calder)).toMatchObject({
        answers: {},
        workHistory: { work: [], education: [] },
        savedAnswers: [],
        jobAnswers: [],
        resume: null,
      });
    });

    it('carries the confident categories that let a saved answer meet other wordings, read with no job site', async () => {
      // Seen on another form: this user never filled one that asks it.
      const leaving = 'What is your reason for leaving your current or most recent 3 employers?';
      const savedAs = 'Why are you looking to leave your current job?';
      const visa = 'Will you now or in the future require sponsorship for employment?';
      await api
        .as(sam.cookie)('put', '/me/answers')
        .send({ question: savedAs, answer: 'A smaller team.' })
        .expect(200);
      await api
        .as(sam.cookie)('put', '/me/answers')
        .send({ question: visa, answer: 'No' })
        .expect(200);
      const row = (question: string, category: string, confident: boolean) => ({
        question_key: questionKey(question),
        question,
        kind: 'text' as const,
        options: '[]',
        first_seen_at: recent(1),
        category,
        subject: null,
        confident,
        set_by: 'questions-v1',
        categorized_at: recent(1),
      });
      await api.t.db
        .insertInto('question_categories')
        .values([
          row(leaving, 'why_leaving', true),
          row(savedAs, 'why_leaving', true),
          row('Why did you leave your last job?', 'why_leaving', false),
          row(visa, 'visa_sponsorship', true),
          row('Do you need a visa?', 'visa_sponsorship', true),
        ])
        .onConflict((oc) => oc.column('question_key').doNothing())
        .execute();

      // The wordings of a reuse category the user saved an answer for, the confident ones only;
      // nothing of a profile category, which the profile answers.
      const categories = (await plan(sam, stripe)).questionCategories ?? [];
      expect(Object.fromEntries(categories.map((c) => [c.key, c.category]))).toEqual({
        [questionKey(leaving)]: 'why_leaving',
        [questionKey(savedAs)]: 'why_leaving',
      });
      // Another user's answers say nothing of theirs.
      expect((await plan(alex, stripe)).questionCategories ?? []).toEqual([]);
    });

    it('names the open posting the job shows, or, once the job is closed, the one closed last', async () => {
      expect((await plan(sam, stripe)).job).toMatchObject({
        status: 'open',
        externalId: '8243615-repost-1',
      });
      expect((await plan(sam, closed)).job).toMatchObject({
        status: 'closed',
        ats: 'lever',
        externalId: '449dab93-d089-4094-ab7e-1cea3e2ad4d1-repost-1',
      });
    });

    it('a job that does not exist, or an id that is none, is not found', async () => {
      for (const id of ['999999999', 'abc', '1;2'])
        await asExtension(sam, 'get', `/autofill/jobs/${encodeURIComponent(id)}`).expect(404);
    });
  });

  it('GET /autofill/account: whose extension this is', async () => {
    const theirs = async (user: User) =>
      (await asExtension(user, 'get', '/autofill/account').expect(200)).body as { email: string };
    const me = (await api.as(sam.cookie)('get', '/me').expect(200)).body as { email: string };
    expect(await theirs(sam)).toEqual({ email: me.email });
    expect((await theirs(alex)).email).not.toBe(me.email);
  });

  it("GET /autofill/resume: the user's own CV, kept in no cache; 404 without one", async () => {
    await api
      .as(sam.cookie)('put', '/me/resume')
      .set('Content-Type', 'application/pdf')
      .set('X-File-Name', 'sam.pdf')
      .send(PDF)
      .expect(200);
    const mine = await asExtension(sam, 'get', '/autofill/resume').expect(200);
    expect(mine.headers['content-type']).toBe('application/pdf');
    expect(mine.headers['cache-control']).toBe('no-store');
    expect(mine.body).toEqual(PDF);
    await asExtension(alex, 'get', '/autofill/resume').expect(404);
  });

  describe('PUT /autofill/jobs/:jobId/run: how the fill goes', () => {
    it('puts the job on the tracker, and the card shows the run', async () => {
      const run = AutofillRun.parse((await report(sam, calder).expect(200)).body);
      expect(run).toMatchObject({ state: 'filling', filled: 0, total: 0 });
      expect(await cards(sam)).toMatchObject([
        { jobId: calder, stage: 'saved', autofill: { state: 'filling', startedAt: run.startedAt } },
      ]);
      expect(await cards(alex)).toEqual([]);
    });

    it('a card the user removed stays removed when the form’s tab is closed: 404, and nothing is kept', async () => {
      await report(sam, calder).expect(200);
      await report(sam, calder, { ...FILLING, state: 'needs_check' }).expect(200);
      await api.as(sam.cookie)('delete', `/me/applications/${calder}?stage=saved`).expect(204);
      await report(sam, calder, { ...FILLING, state: 'failed', failure: 'tab_closed' }).expect(404);
      expect(await cards(sam)).toEqual([]);
    });

    it('keeps one run per fill: filling again after it ended starts a new one; the questions stay', async () => {
      const first = AutofillRun.parse(
        (await report(sam, calder, { ...FILLING, questions: [VISA] }).expect(200)).body,
      );
      const done = AutofillRun.parse(
        (
          await report(sam, calder, {
            state: 'filled',
            filled: 4,
            total: 5,
            needsYou: ['Why us?'],
            failure: null,
          }).expect(200)
        ).body,
      );
      expect(done).toMatchObject({ startedAt: first.startedAt, needsYou: ['Why us?'] });
      const again = AutofillRun.parse((await report(sam, calder).expect(200)).body);
      expect(again.startedAt > first.startedAt).toBe(true);
      const row = await api.t.db
        .selectFrom('autofill_runs')
        .select('questions')
        .where('user_id', '=', sam.id)
        .executeTakeFirstOrThrow();
      expect(row.questions).toEqual([VISA]);
    });

    it('the questions it saw are what GetFormQuestions gives, to this user only', async () => {
      const questions = api.app.get(GetFormQuestions, { strict: false });
      await report(sam, calder, { ...FILLING, questions: [VISA] }).expect(200);
      expect(await questions.execute(sam.id, calder)).toEqual({
        kind: 'questions',
        source: 'last_fill',
        questions: [VISA],
      });
      // Calder's board is on Ashby, whose questions are never fetched.
      expect((await questions.execute(alex.id, calder)).kind).toBe('unknown');
    });

    it('two reports at once on a job with no card both land on one run', async () => {
      const [a, b] = await Promise.all([report(sam, calder), report(sam, calder)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(a.body.startedAt).toBe(b.body.startedAt);
    });

    it('a hidden job is 409 and keeps nothing; a job that does not exist is 404', async () => {
      await api.as(sam.cookie)('post', `/me/jobs/${calder}/hide`).send({}).expect(204);
      const refused = await report(sam, calder).expect(409);
      expect(refused.body).toMatchObject({ error: 'hidden' });
      expect(await cards(sam)).toEqual([]);
      await report(sam, '999999999').expect(404);
    });

    it('a report that does not fit is 400, names the field and repeats none of its text', async () => {
      const secret = 'a question with a private word';
      for (const body of [
        { ...FILLING, state: 'submitted', needsYou: [secret] },
        { ...FILLING, state: 'failed' },
        { ...FILLING, filled: 6 },
        { ...FILLING, needsYou: [`${secret}\u0000`] },
        { ...FILLING, needsYou: [`${secret}\ud800`] },
        [],
      ]) {
        const res = await report(sam, calder, body).expect(400);
        expect(JSON.stringify(res.body)).not.toContain(secret);
      }
      expect(await cards(sam)).toEqual([]);
    });

    it('a body over 100 KB is refused whole', async () => {
      const options = Array.from({ length: 300 }, (_, i) => `${i}`.padEnd(300, 'x'));
      const questions = [0, 1].map((i) => ({ ...VISA, question: `Q${i}`, options }));
      await report(sam, calder, { ...FILLING, questions }).expect(413);
      expect(await cards(sam)).toEqual([]);
    });
  });

  describe('POST /autofill/jobs/:jobId/answers: the answers the user agreed to save', () => {
    const save = (user: User, jobId: string, body: object) =>
      asExtension(user, 'post', `/autofill/jobs/${jobId}/answers`).send(body);
    const notice = { question: 'Notice period', answer: 'One month' };
    const why = { question: 'Why us?', answer: 'The product.' };

    it('says which were kept where, and which were not and why', async () => {
      const res = await save(sam, calder, {
        forAllJobs: [notice, { question: 'Why Calder?', answer: 'The product.' }],
        forThisJob: [why, { question: '???', answer: 'Yes' }],
      }).expect(200);
      expect(SaveAnswersResponse.parse(res.body)).toMatchObject({
        forAllJobs: {
          saved: [notice],
          refused: [{ question: 'Why Calder?', reason: 'about_company' }],
        },
        forThisJob: { saved: [why], refused: [{ question: '???', reason: 'no_question' }] },
        profile: [],
      });
      expect(await cards(sam)).toMatchObject([{ jobId: calder, stage: 'saved', keptAnswers: 1 }]);
      const mine = await api.as(sam.cookie)('get', '/me/answers').expect(200);
      expect(mine.body.answers).toMatchObject([notice]);
      // Where it came from goes with it, to the web app and to the next form.
      const source = { jobId: calder, company: 'calder' };
      expect(mine.body.answers[0].source).toEqual(source);
      const plan = await asExtension(sam, 'get', `/autofill/jobs/${stripe}`).expect(200);
      expect(AutofillPlan.parse(plan.body).savedAnswers).toMatchObject([{ ...notice, source }]);
      const theirs = await api.as(alex.cookie)('get', '/me/answers').expect(200);
      expect(theirs.body.answers).toEqual([]);
    });

    it('a hidden job is 409 and a job that does not exist 404: nothing is kept, in either group', async () => {
      await api.as(sam.cookie)('post', `/me/jobs/${calder}/hide`).send({}).expect(204);
      const both = { forAllJobs: [notice], forThisJob: [why] };
      await save(sam, calder, both).expect(409);
      await save(sam, '999999999', both).expect(404);
      await save(sam, calder, { forAllJobs: [notice] }).expect(400);
      const mine = await api.as(sam.cookie)('get', '/me/answers').expect(200);
      expect(mine.body.answers).toEqual([]);
    });
  });

  describe('POST /autofill/jobs/:jobId/answers/undo: takes back an answer saved on the form', () => {
    const save = (user: User, jobId: string, body: object) =>
      asExtension(user, 'post', `/autofill/jobs/${jobId}/answers`).send(body).expect(200);
    const undo = (user: User, jobId: string, body: object) =>
      asExtension(user, 'post', `/autofill/jobs/${jobId}/answers/undo`).send(body);
    const notice = { question: 'Notice period', answer: 'One month' };
    const why = { question: 'Why us?', answer: 'The product.' };
    const forAll = async (user: User) =>
      (await api.as(user.cookie)('get', '/me/answers').expect(200)).body.answers as object[];
    const forJob = async (user: User, jobId: string) =>
      (await api.as(user.cookie)('get', `/me/applications/${jobId}/answers`).expect(200)).body
        .answers as object[];

    it('removes what the save kept, here and for all jobs, and puts back what was there before', async () => {
      await api
        .as(sam.cookie)('put', '/me/answers')
        .send({ ...notice, answer: 'Two weeks' });
      await save(sam, calder, { forAllJobs: [notice], forThisJob: [notice, why] });
      await undo(sam, calder, {
        ...notice,
        before: { forThisJob: null, forAllJobs: { answer: 'Two weeks', sourceJobId: null } },
      }).expect(204);
      await undo(sam, calder, { ...why, before: { forThisJob: null } }).expect(204);
      expect(await forAll(sam)).toMatchObject([{ ...notice, answer: 'Two weeks', source: null }]);
      expect(await forJob(sam, calder)).toEqual([]);
    });

    it('leaves an answer changed since, one for all jobs saved from another form, and other users’', async () => {
      await save(sam, calder, { forAllJobs: [notice], forThisJob: [notice, why] });
      const before = { forThisJob: null, forAllJobs: null };
      await undo(alex, calder, { ...notice, before }).expect(204);
      expect(await forJob(sam, calder)).toHaveLength(2);
      await save(sam, stripe, {
        forAllJobs: [{ ...notice, answer: 'Three months' }],
        forThisJob: [],
      });
      await save(sam, calder, { forAllJobs: [], forThisJob: [{ ...why, answer: 'The team.' }] });
      await undo(sam, calder, { ...notice, before }).expect(204);
      await undo(sam, calder, { ...why, before }).expect(204);
      expect(await forJob(sam, calder)).toMatchObject([{ ...why, answer: 'The team.' }]);
      expect(await forAll(sam)).toMatchObject([
        { ...notice, answer: 'Three months', source: { jobId: stripe } },
      ]);
    });

    it('a job that does not exist is 404; a body that does not fit is 400', async () => {
      await undo(sam, '999999999', { ...notice, before: { forThisJob: null } }).expect(404);
      await undo(sam, calder, { ...notice }).expect(400);
      await undo(sam, calder, { question: '', answer: 'x', before: { forThisJob: null } }).expect(
        400,
      );
    });
  });

  describe('facts typed on a form fill the profile only where it is empty', () => {
    const save = (user: User, body: object) =>
      asExtension(user, 'post', `/autofill/jobs/${calder}/answers`).send(body).expect(200);
    const profile = async (user: User) =>
      (await api.as(user.cookie)('get', '/me/profile').expect(200)).body.answers as object;
    const notice = { question: 'Notice period', answer: 'One month' };
    const pay = { ask: 85000, currency: 'EUR', period: 'year' };

    it('fills an empty notice period and pay, says which, and writes over nothing', async () => {
      const first = await save(sam, {
        forAllJobs: [],
        forThisJob: [notice],
        profile: { noticePeriod: 'one_month', pay },
      });
      expect(SaveAnswersResponse.parse(first.body).profile).toEqual(['noticePeriod', 'pay']);
      expect(await profile(sam)).toEqual({ work: { noticePeriod: 'one_month' }, pay });
      const again = await save(sam, {
        forAllJobs: [],
        forThisJob: [notice],
        profile: { noticePeriod: 'two_weeks', pay: { ...pay, ask: 90000 } },
      });
      expect(again.body.profile).toEqual([]);
      expect(await profile(sam)).toEqual({ work: { noticePeriod: 'one_month' }, pay });
      // Another user's profile is their own.
      expect(await profile(alex)).toEqual({});
    });

    it('Undo takes back what the save filled, while the profile still says it', async () => {
      await api
        .as(sam.cookie)('patch', '/me/profile')
        .send({ answers: { work: { onsite: true } } })
        .expect(200);
      await save(sam, {
        forAllJobs: [],
        forThisJob: [notice],
        profile: { noticePeriod: 'one_month' },
      });
      await asExtension(sam, 'post', `/autofill/jobs/${calder}/answers/undo`)
        .send({ ...notice, before: { forThisJob: null }, profile: { noticePeriod: 'one_month' } })
        .expect(204);
      expect(await profile(sam)).toEqual({ work: { onsite: true } });
    });
  });

  describe('POST /autofill/jobs/:jobId/applied: the site confirmed the application', () => {
    const applied = (user: User, jobId: string) =>
      asExtension(user, 'post', `/autofill/jobs/${jobId}/applied`).send({});

    it('moves the card to Applied, learned from the extension, saving the job first if needed', async () => {
      await applied(sam, calder).expect(204);
      expect(await cards(sam)).toMatchObject([
        { jobId: calder, stage: 'applied', appliedHow: 'extension' },
      ]);
      expect(await cards(alex)).toEqual([]);
    });

    it('never moves a later stage back, and a second word changes nothing', async () => {
      await applied(sam, calder).expect(204);
      const before = await cards(sam);
      await applied(sam, calder).expect(204);
      expect(await cards(sam)).toEqual(before);
      await api
        .as(sam.cookie)('patch', `/me/applications/${calder}`)
        .send({ stage: 'interviewing' })
        .expect(200);
      await applied(sam, calder).expect(204);
      expect(await cards(sam)).toMatchObject([{ stage: 'interviewing', appliedHow: 'extension' }]);
    });

    it('a hidden job is 409; a job that does not exist is 404', async () => {
      await api.as(sam.cookie)('post', `/me/jobs/${calder}/hide`).send({}).expect(204);
      await applied(sam, calder).expect(409);
      await applied(sam, '999999999').expect(404);
    });
  });

  describe('who may call (ADR 018)', () => {
    const answers = {
      forAllJobs: [{ question: 'Notice period', answer: 'a-private-answer' }],
      forThisJob: [{ question: 'Why us?', answer: 'a-private-answer' }],
    };
    /** Every route, with a body it takes. */
    const routes = (jobId: string): [Method, string, object | undefined][] => [
      ['get', `/autofill/jobs/${jobId}`, undefined],
      ['get', '/autofill/account', undefined],
      ['get', '/autofill/resume', undefined],
      ['put', `/autofill/jobs/${jobId}/run`, FILLING],
      ['post', `/autofill/jobs/${jobId}/answers`, answers],
      ['post', `/autofill/jobs/${jobId}/applied`, {}],
    ];
    /** Every route, called with these headers: its status, and that the answer lets no page read it. */
    const statuses = async (headers: Record<string, string>) => {
      const got: number[] = [];
      for (const [method, path, body] of routes(calder)) {
        const call = request(api.app.getHttpServer())[method](path).set(headers);
        const res = await (body ? call.send(body) : call);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
        expect(res.headers['cache-control'], path).toBe('no-store');
        if (res.status === 401) expect(res.headers['www-authenticate'], path).toMatch(/^Bearer/);
        got.push(res.status);
      }
      return got;
    };
    const all = (status: number) => routes(calder).map(() => status);
    const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

    it('no token, a made-up one, or a refresh token: 401 on every route', async () => {
      expect(await statuses({})).toEqual(all(401));
      expect(await statuses(bearer('jfa_made-up'))).toEqual(all(401));
      expect(await statuses(bearer(`jfa_${'a'.repeat(43)}`))).toEqual(all(401));
      expect(await statuses(bearer(sam.extension.refreshToken))).toEqual(all(401));
    });

    it('the session cookie is worth nothing here, from the app’s own page or from none', async () => {
      expect(await statuses({ Cookie: sam.cookie })).toEqual(all(401));
      expect(await statuses({ Cookie: sam.cookie, Origin: APP })).toEqual(all(403));
      expect(await cards(sam)).toEqual([]);
    });

    it("an assistant's token is refused on every route, and the extension's at /mcp", async () => {
      const assistant = await connectAssistant(api, sam.cookie);
      expect(await statuses(bearer(assistant.accessToken))).toEqual(all(401));
      const list = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
      const atMcp = (token: string) =>
        request(api.app.getHttpServer())
          .post('/mcp')
          .set(bearer(token))
          .set('Accept', 'application/json, text/event-stream')
          .send(list);
      await atMcp(assistant.accessToken).expect(200);
      await atMcp(sam.extension.accessToken).expect(401);
    });

    it('a connection the user disconnects is refused at once', async () => {
      await asExtension(sam, 'get', `/autofill/jobs/${calder}`).expect(200);
      await api
        .as(sam.cookie)('delete', `/me/connections/${sam.extension.connectionId}`)
        .expect(204);
      expect(await statuses(bearer(sam.extension.accessToken))).toEqual(all(401));
    });

    it('a web page or another extension may not call, whatever token it holds', async () => {
      for (const origin of [
        APP,
        'https://evil.example',
        'null',
        'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        `${EXTENSION}.evil.example`,
      ])
        expect(await statuses({ ...bearer(sam.extension.accessToken), Origin: origin })).toEqual(
          all(403),
        );
      expect(await cards(sam)).toEqual([]);
    });

    it('the store copy, with the id this deploy names, may call as the copy built from source does', async () => {
      await asExtension(sam, 'put', `/autofill/jobs/${calder}/run`)
        .set('Origin', `chrome-extension://${STORE_ID}`)
        .send(FILLING)
        .expect(200);
    });

    it("another user's job, run and answers are never seen or touched: each token has its own", async () => {
      await report(sam, calder, { ...FILLING, questions: [VISA] }).expect(200);
      await asExtension(sam, 'post', `/autofill/jobs/${calder}/answers`).send(answers).expect(200);
      const before = await cards(sam);
      const theirs = await asExtension(alex, 'get', `/autofill/jobs/${calder}`).expect(200);
      expect(JSON.stringify(theirs.body)).not.toContain('a-private-answer');
      await report(alex, calder).expect(200);
      await report(alex, calder, { ...FILLING, state: 'filled' }).expect(200);
      await asExtension(alex, 'post', `/autofill/jobs/${calder}/applied`).send({}).expect(204);
      expect(await cards(sam)).toEqual(before);
    });

    it('a connection over its limit is told to wait; another is not', async () => {
      const now = new Date();
      const window = MCP_LIMITS.connection.windowMs;
      await api.t.db
        .insertInto('mcp_rate_limits')
        .values(
          [0, window].map((ahead) => ({
            scope: 'connection' as const,
            key_hash: sha256(sam.extension.connectionId),
            window_start: windowStart(new Date(now.getTime() + ahead), window),
            hits: MCP_LIMITS.connection.max,
          })),
        )
        .execute();
      const limited = await asExtension(sam, 'get', `/autofill/jobs/${calder}`).expect(429);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      await asExtension(alex, 'get', `/autofill/jobs/${calder}`).expect(200);
    });

    it('the log names no answer and no question, however a request ends', async () => {
      const lines: string[] = [];
      const spies = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation((...said: unknown[]) => {
          lines.push(JSON.stringify(said));
        }),
      );
      try {
        const asked = { ...FILLING, needsYou: ['a-private-question'] };
        await report(sam, calder, asked).expect(200);
        await asExtension(sam, 'post', `/autofill/jobs/${calder}/answers`)
          .send(answers)
          .expect(200);
        await report(sam, calder, { ...asked, state: 'a-private-question' }).expect(400);
        // Cut off in the middle: a JSON error quotes the text around it.
        await asExtension(sam, 'post', `/autofill/jobs/${calder}/answers`)
          .set('Content-Type', 'application/json')
          .send('{"forAllJobs":[{"answer":a-private-answer')
          .expect(400);
        await api.as(sam.cookie)('post', `/me/jobs/${stripe}/hide`).send({}).expect(204);
        await asExtension(sam, 'post', `/autofill/jobs/${stripe}/answers`)
          .send(answers)
          .expect(409);
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
      expect(lines.join('\n')).toContain('autofill run');
      expect(lines.join('\n')).not.toMatch(/a-private|Why us|Notice period/);
    });
  });
});
