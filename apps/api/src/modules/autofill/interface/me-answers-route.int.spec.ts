import { SavedAnswer, SavedAnswersResponse } from '@jobfily/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signedInApi, type SignedInApi } from '../../../testing/signed-in-api.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { SaveFormAnswers } from '../application/fill.js';

// GET, PUT and DELETE /me/answers through the real NestJS app on real Postgres, with made-up people.
describe('/me/answers', { timeout: 120_000 }, () => {
  let api: SignedInApi;
  beforeAll(async () => {
    api = await signedInApi();
  });
  afterAll(async () => {
    await api?.close();
  });

  const list = async (cookie: string) =>
    SavedAnswersResponse.parse((await api.as(cookie)('get', '/me/answers').expect(200)).body)
      .answers;
  const put = (cookie: string, body: object) => api.as(cookie)('put', '/me/answers').send(body);
  const remove = (cookie: string, question: string) =>
    api.as(cookie)('delete', `/me/answers?question=${encodeURIComponent(question)}`);
  const problems = async (cookie: string, body: object) =>
    ((await put(cookie, body).expect(400)).body as { problems: string[] }).problems;

  it('needs a session (401), and a change the app’s own origin (403)', async () => {
    await api.anyone('get', '/me/answers').expect(401);
    await api.anyone('put', '/me/answers').send({ question: 'Q', answer: 'A' }).expect(401);
    await api.anyone('delete', '/me/answers?question=Q').expect(401);
    const { cookie } = await api.newUser();
    await put(cookie, { question: 'Notice period', answer: 'One month' }).expect(200);
    const evil = api.as(cookie, 'https://evil.example');
    await evil('put', '/me/answers')
      .send({ question: 'Notice period', answer: 'None' })
      .expect(403);
    await evil('delete', '/me/answers?question=Notice%20period').expect(403);
    expect(await list(cookie)).toMatchObject([{ answer: 'One month' }]);
  });

  it('PUT saves one, changes it when the same question is asked in another way, and GET lists by question', async () => {
    const { cookie } = await api.newUser();
    expect(await list(cookie)).toEqual([]);
    const saved = await put(cookie, { question: ' Notice period? ', answer: 'Two weeks' }).expect(
      200,
    );
    expect(SavedAnswer.parse(saved.body)).toMatchObject({
      question: 'Notice period?',
      answer: 'Two weeks',
    });
    await put(cookie, { question: 'Favourite editor', answer: 'Vim' }).expect(200);
    await put(cookie, { question: 'NOTICE PERIOD *', answer: 'One month' }).expect(200);
    expect((await list(cookie)).map((a) => [a.question, a.answer])).toEqual([
      ['Favourite editor', 'Vim'],
      ['NOTICE PERIOD *', 'One month'],
    ]);
  });

  it('refuses a blank, a question with no words and an answer for one company, naming the field', async () => {
    const { cookie } = await api.newUser();
    expect(await problems(cookie, { question: 'Notice period', answer: ' ' })).toEqual([
      expect.stringMatching(/^answer:/),
    ]);
    expect(await problems(cookie, { question: '?!', answer: 'Yes' })).toEqual([
      expect.stringMatching(/^question:/),
    ]);
    expect(await problems(cookie, { question: 'Why us?', answer: 'The product.' })).toEqual([
      'question: about one company only',
    ]);
    expect(await problems(cookie, { question: 'Skills', answer: 'a\u0000b' })).toEqual([
      'answer: a character that cannot be saved',
    ]);
    expect(await list(cookie)).toEqual([]);
  });

  it('refuses a new question once 300 are saved (400), and still changes a saved one', async () => {
    const { cookie, id } = await api.newUser();
    await sql`insert into saved_answers (user_id, question_key, question, answer, updated_at)
      select ${id}::uuid, 'question ' || n, 'Question ' || n, 'Yes', now()
      from generate_series(1, 300) n`.execute(api.t.db);
    expect(await problems(cookie, { question: 'One more', answer: 'Yes' })).toEqual([
      'question: at most 300 answers are kept',
    ]);
    await put(cookie, { question: 'Question 7', answer: 'No' }).expect(200);
    expect(await list(cookie)).toHaveLength(300);
  });

  it('DELETE removes one (204); one that is not there is 404; no question is 400', async () => {
    const { cookie } = await api.newUser();
    await put(cookie, { question: 'Notice period?', answer: 'One month' }).expect(200);
    await remove(cookie, 'Notice period').expect(204);
    await remove(cookie, 'Notice period').expect(404);
    await api.as(cookie)('delete', '/me/answers').expect(400);
    expect(await list(cookie)).toEqual([]);
  });

  it("user B never sees, changes or deletes user A's answers: 404, as for one that does not exist (data rule 7, eval 13)", async () => {
    const a = await api.newUser();
    const b = await api.newUser();
    await put(a.cookie, { question: 'Notice period', answer: 'One month' }).expect(200);
    expect(await list(b.cookie)).toEqual([]);
    expect((await remove(b.cookie, 'Notice period').expect(404)).body).toEqual({
      error: 'not_found',
    });
    await put(b.cookie, { question: 'Notice period', answer: 'None', userId: a.id }).expect(200);
    expect(await list(a.cookie)).toMatchObject([{ answer: 'One month' }]);
  });

  it('GET /me/applications/:jobId/answers gives those kept for that job, to its user only; 404 with no card', async () => {
    const at = new Date();
    const [job] = await storeTuneJobs(api.t.db, [
      {
        id: 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119',
        postedAt: at,
        firstSeen: at,
      },
    ]);
    const path = `/me/applications/${job!.jobId}/answers`;
    const sam = await api.newUser();
    const alex = await api.newUser();
    await api.anyone('get', path).expect(401);
    const why = { question: 'Why us?', answer: 'The product.' };
    await api.app
      .get(SaveFormAnswers)
      .execute(sam.id, job!.jobId, { forAllJobs: [], forThisJob: [why] });
    const read = await api.as(sam.cookie)('get', path).expect(200);
    expect(SavedAnswersResponse.parse(read.body).answers).toMatchObject([why]);

    expect((await api.as(alex.cookie)('get', path).expect(404)).body).toEqual({
      error: 'not_found',
    });
    await api.as(alex.cookie)('put', `/me/applications/${job!.jobId}`).expect(200);
    expect((await api.as(alex.cookie)('get', path).expect(200)).body).toEqual({ answers: [] });
    await api.as(sam.cookie)('get', '/me/applications/abc/answers').expect(404);
  });
});
