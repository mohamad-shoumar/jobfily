import { WorkHistoryResponse } from '@jobfily/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signedInApi, type SignedInApi } from '../../../testing/signed-in-api.js';

// GET and PUT /me/work-history through the real NestJS app on real Postgres, with made-up people.
const JOB = {
  company: 'Example Labs',
  title: 'Developer',
  location: 'Porto',
  start: '2022-03',
  end: null,
  current: true,
  description: 'Built the booking service.',
};
const SCHOOL = {
  school: 'University of Example',
  degree: 'BSc',
  field: 'Computer science',
  start: '2017-09',
  end: '2020-06',
};

describe('/me/work-history', { timeout: 120_000 }, () => {
  let api: SignedInApi;
  beforeAll(async () => {
    api = await signedInApi();
  });
  afterAll(async () => {
    await api?.close();
  });

  const read = async (cookie: string) =>
    WorkHistoryResponse.parse((await api.as(cookie)('get', '/me/work-history').expect(200)).body);

  it('needs a session (401), and a change the app’s own origin (403)', async () => {
    await api.anyone('get', '/me/work-history').expect(401);
    await api.anyone('put', '/me/work-history').send({ work: [], education: [] }).expect(401);
    const { cookie } = await api.newUser();
    await api
      .as(cookie, 'https://evil.example')('put', '/me/work-history')
      .send({ work: [JOB], education: [] })
      .expect(403);
    expect((await read(cookie)).work).toEqual([]);
  });

  it('is empty, with no date, until something is saved', async () => {
    const { cookie } = await api.newUser();
    expect(await read(cookie)).toEqual({ work: [], education: [], updatedAt: null });
  });

  it('PUT replaces the whole history; blanks come back as null, texts trimmed', async () => {
    const { cookie } = await api.newUser();
    const put = (body: object) => api.as(cookie)('put', '/me/work-history').send(body);
    const first = WorkHistoryResponse.parse(
      (
        await put({
          work: [JOB, { company: ' Sample Systems ', title: 'Intern', location: '  ' }],
          education: [SCHOOL],
        }).expect(200)
      ).body,
    );
    expect(first.work).toEqual([
      JOB,
      {
        company: 'Sample Systems',
        title: 'Intern',
        location: null,
        start: null,
        end: null,
        current: false,
        description: null,
      },
    ]);
    expect(first.education).toEqual([SCHOOL]);
    expect(first.updatedAt).not.toBeNull();
    await put({ work: [], education: [SCHOOL] }).expect(200);
    expect(await read(cookie)).toMatchObject({ work: [], education: [SCHOOL] });
  });

  it('PUT with basedOn answers 409 changed when another save came first, and keeps that one', async () => {
    const { cookie } = await api.newUser();
    const put = (body: object) => api.as(cookie)('put', '/me/work-history').send(body);
    const first = (await put({ work: [JOB], education: [], basedOn: null }).expect(200)).body as {
      updatedAt: string;
    };
    const mine = { work: [], education: [SCHOOL] };
    expect((await put({ ...mine, basedOn: null }).expect(409)).body).toMatchObject({
      error: 'changed',
    });
    expect(await read(cookie)).toEqual(first);
    await put({ ...mine, basedOn: 'yesterday' }).expect(400);
    await put({ ...mine, basedOn: first.updatedAt }).expect(200);
    expect(await read(cookie)).toMatchObject(mine);
  });

  it('refuses a bad value with 400 naming the field, and keeps what was saved', async () => {
    const { cookie } = await api.newUser();
    const put = (body: object) => api.as(cookie)('put', '/me/work-history').send(body);
    await put({ work: [JOB], education: [] }).expect(200);
    for (const [body, field] of [
      [{ work: [{ ...JOB, company: ' ' }], education: [] }, 'work.0.company'],
      [{ work: [{ ...JOB, current: false, end: '2021-01' }], education: [] }, 'work.0.end'],
      [{ work: [{ ...JOB, start: '2022-13' }], education: [] }, 'work.0.start'],
      [{ work: [], education: [{ ...SCHOOL, school: undefined }] }, 'education.0.school'],
      [{ work: [{ ...JOB, title: 'a\u0000b' }], education: [] }, 'work.0.title'],
      [{ education: [] }, 'work'],
    ] as const) {
      const res = await put(body).expect(400);
      expect(
        (res.body as { problems: string[] }).problems.some((p) => p.startsWith(`${field}:`)),
        `${field} in ${JSON.stringify(res.body)}`,
      ).toBe(true);
    }
    expect((await read(cookie)).work).toEqual([JOB]);
  });

  it('a saved entry that no longer fits reads as left out, not as a broken page', async () => {
    const { cookie, id } = await api.newUser();
    await sql`insert into work_histories (user_id, work, education, updated_at)
      values (${id}, ${JSON.stringify([{ company: 'Old shape' }, JOB])}, '[]', now())`.execute(
      api.t.db,
    );
    expect((await read(cookie)).work).toEqual([JOB]);
  });

  it("user B never sees or changes user A's history (data rule 7, eval 13)", async () => {
    const a = await api.newUser();
    const b = await api.newUser();
    await api
      .as(a.cookie)('put', '/me/work-history')
      .send({ work: [JOB], education: [] })
      .expect(200);
    expect((await read(b.cookie)).work).toEqual([]);
    // A user id in the body is not a field of the contract: the session decides whose row it is.
    await api
      .as(b.cookie)('put', '/me/work-history')
      .send({ work: [], education: [SCHOOL], userId: a.id, user_id: a.id })
      .expect(200);
    expect(await read(a.cookie)).toMatchObject({ work: [JOB], education: [] });
  });

  it('the longest history the contract takes is saved in any script; a body past that is 413 with a code', async () => {
    const { cookie } = await api.newUser();
    const work = Array.from({ length: 30 }, () => ({ ...JOB, description: '漢'.repeat(4000) }));
    const put = (body: object) => api.as(cookie)('put', '/me/work-history').send(body);
    await put({ work, education: [SCHOOL] }).expect(200);
    expect((await read(cookie)).work).toHaveLength(30);
    const more = await put({ work, education: [], more: 'x'.repeat(200_000) }).expect(413);
    expect(more.body).toMatchObject({ error: 'too_much_text' });
  });
});
