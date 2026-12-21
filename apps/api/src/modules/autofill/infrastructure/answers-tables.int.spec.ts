import type { AutofillReport } from '@jobfily/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import type { KeyedAnswer } from '../domain/answers.js';
import { nextRun } from '../domain/run.js';
import { KyselyJobAnswers, KyselySavedAnswers } from './kysely-answers.js';
import { KyselyRuns } from './kysely-runs.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');
const answer = (key: string, text = 'Yes'): KeyedAnswer => ({
  key,
  question: key.toUpperCase(),
  answer: text,
});

describe('saved_answers and application_answers (migration 0019) on real Postgres 16', () => {
  let t: TestDatabase;
  let jobs: string[];
  let sam: string;
  let alex: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    const { rows } = await sql<{ id: string }>`
      with company as (insert into companies (name) values ('Example') returning id)
      insert into jobs (company_id, title, role, tagger_version, dedup_key)
      select id, 'Backend Engineer', 'backend', 'code-v1', 'example|backend engineer|' || n
      from company, generate_series(1, 2) n returning id`.execute(t.db);
    jobs = rows.map((r) => r.id);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(t.db);
    const { rows } = await sql<{ id: string }>`
      insert into users (email) values ('sam@example.com'), ('alex@example.com') returning id`.execute(
      t.db,
    );
    [sam, alex] = rows.map((r) => r.id) as [string, string];
  });
  const card = (userId: string, jobId: string) =>
    sql`insert into applications (user_id, job_id, stage, saved_at, stage_changed_at)
      values (${userId}, ${jobId}, 'saved', ${T1}, ${T1})`.execute(t.db);

  it('refuses an empty key, question or answer, and ones over their length', async () => {
    const insert = (key: string, question: string, text: string) =>
      sql`insert into saved_answers (user_id, question_key, question, answer, updated_at)
        values (${sam}, ${key}, ${question}, ${text}, ${T1})`
        .execute(t.db)
        .then(
          () => 'accepted',
          (e: { code?: string }) => e.code,
        );
    const CHECK = '23514';
    expect(await insert('', 'Q', 'A')).toBe(CHECK);
    expect(await insert('q', '', 'A')).toBe(CHECK);
    expect(await insert('q', 'Q', '')).toBe(CHECK);
    expect(await insert('q'.repeat(501), 'Q', 'A')).toBe(CHECK);
    expect(await insert('q', 'Q'.repeat(1001), 'A')).toBe(CHECK);
    expect(await insert('q', 'Q', 'A'.repeat(5001))).toBe(CHECK);
    expect(await insert('q', 'Q', 'A')).toBe('accepted');
  });

  describe('answers for all jobs', () => {
    it('are kept by question key, listed by question, and changed in place', async () => {
      const store = new KyselySavedAnswers(t.db);
      const first = await store.save(sam, [answer('notice period'), answer('gpa', '3.9')], T1, 10);
      expect(first.full).toEqual([]);
      const second = await store.save(
        sam,
        [answer('notice period', 'One month'), answer('gpa', '3.9')],
        T2,
        10,
      );
      expect(second.saved.map((a) => a.updatedAt)).toEqual([T2, T1]);
      expect(await store.list(sam)).toEqual([
        { key: 'gpa', question: 'GPA', answer: '3.9', updatedAt: T1, source: null },
        {
          key: 'notice period',
          question: 'NOTICE PERIOD',
          answer: 'One month',
          updatedAt: T2,
          source: null,
        },
      ]);
      expect(await store.list(alex)).toEqual([]);
      expect(await store.delete(alex, 'gpa')).toBe(false);
      expect(await store.delete(sam, 'gpa')).toBe(true);
      expect(await store.delete(sam, 'gpa')).toBe(false);
    });

    it('several are saved together or not at all', async () => {
      const store = new KyselySavedAnswers(t.db);
      const bad = { ...answer('too long'), answer: 'x'.repeat(5001) };
      await expect(store.save(sam, [answer('gpa'), bad], T1, 10)).rejects.toThrow();
      expect(await store.list(sam)).toEqual([]);
    });

    it('saves at once never pass the limit between them', async () => {
      const store = new KyselySavedAnswers(t.db);
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          store.save(sam, [answer(`a ${i}`), answer(`b ${i}`)], T1, 5),
        ),
      );
      expect(await store.list(sam)).toHaveLength(5);
      expect(results.flatMap((r) => r.saved)).toHaveLength(5);
      expect(results.flatMap((r) => r.full)).toHaveLength(11);
    });
  });

  describe('where an answer for all jobs came from (migration 0021)', () => {
    it('keeps the job and company of the form it was saved from, and a change made elsewhere keeps them', async () => {
      const store = new KyselySavedAnswers(t.db);
      const [one, two] = jobs as [string, string];
      await store.save(sam, [answer('gpa', '3.9')], T1, 10, { jobId: one, company: 'Example' });
      await store.save(sam, [answer('notice period', 'One month')], T1, 10);
      // Changed on the web app, which names no form: it still came from the first one.
      await store.save(sam, [answer('gpa', '4.0')], T2, 10);
      expect(await store.list(sam)).toMatchObject([
        { key: 'gpa', answer: '4.0', source: { jobId: one, company: 'Example' } },
        { key: 'notice period', source: null },
      ]);
      // Typed again on another form: that one is where it now comes from.
      await store.save(sam, [answer('gpa', '3.8')], T2, 10, { jobId: two, company: 'Other' });
      expect((await store.list(sam))[0]).toMatchObject({
        source: { jobId: two, company: 'Other' },
      });
    });

    it('the database refuses a job without its company, a company without its job, and a job that does not exist', async () => {
      const insert = (jobId: string | null, company: string | null) =>
        sql`insert into saved_answers
          (user_id, question_key, question, answer, updated_at, source_job_id, source_company)
          values (${sam}, 'q', 'Q', 'A', ${T1}, ${jobId}, ${company})`
          .execute(t.db)
          .then(
            () => 'accepted',
            (e: { code?: string }) => e.code,
          );
      const CHECK = '23514';
      expect(await insert(jobs[0]!, null)).toBe(CHECK);
      expect(await insert(null, 'Example')).toBe(CHECK);
      expect(await insert(jobs[0]!, '')).toBe(CHECK);
      expect(await insert('999999', 'Example')).toBe('23503');
      expect(await insert(jobs[0]!, 'Example')).toBe('accepted');
    });
  });

  it('an account deleted while an answer or a report comes in goes, and the other finds no card', async () => {
    const job = jobs[0]!;
    const report: AutofillReport = {
      state: 'filling',
      filled: 0,
      total: 0,
      needsYou: [],
      failure: null,
    };
    const writes = {
      answer: () => new KyselyJobAnswers(t.db).save(sam, job, [answer('why us')], T1, 10),
      report: () => new KyselyRuns(t.db).change(sam, job, (run) => nextRun(run, report, T1)),
    };
    for (const [name, write] of Object.entries(writes)) {
      await sql`insert into users (id, email) values (${sam}, 'sam@example.com')
        on conflict do nothing`.execute(t.db);
      await card(sam, job);
      let written: Promise<unknown>;
      // A deletion holds the user's row first, then needs the card's.
      await t.db.transaction().execute(async (trx) => {
        await sql`select id from users where id = ${sam} for update`.execute(trx);
        written = write();
        written.catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await sql`delete from users where id = ${sam}`.execute(trx);
      });
      expect(await written!, name).toBeNull();
    }
  });

  describe("one job's answers", () => {
    it("need the job's card, are that job's only, and go when the card goes", async () => {
      const store = new KyselyJobAnswers(t.db);
      const [one, two] = jobs as [string, string];
      expect(await store.save(sam, one, [answer('why us')], T1, 10)).toBeNull();
      await card(sam, one);
      await card(sam, two);
      await card(alex, one);
      expect((await store.save(sam, one, [answer('why us')], T1, 10))!.saved).toHaveLength(1);
      expect(await store.list(sam, one)).toEqual([
        { key: 'why us', question: 'WHY US', answer: 'Yes', updatedAt: T1 },
      ]);
      expect(await store.list(sam, two)).toEqual([]);
      expect(await store.list(alex, one)).toEqual([]);
      await sql`delete from applications where user_id = ${sam} and job_id = ${one}`.execute(t.db);
      expect(await store.list(sam, one)).toEqual([]);
    });

    it('a job that does not exist has no card', async () => {
      const store = new KyselyJobAnswers(t.db);
      expect(await store.save(sam, '999999', [answer('why us')], T1, 10)).toBeNull();
    });

    it('saves at once never pass the limit between them', async () => {
      const store = new KyselyJobAnswers(t.db);
      await card(sam, jobs[0]!);
      await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          store.save(sam, jobs[0]!, [answer(`a ${i}`), answer(`b ${i}`)], T1, 5),
        ),
      );
      expect(await store.list(sam, jobs[0]!)).toHaveLength(5);
    });
  });
});
