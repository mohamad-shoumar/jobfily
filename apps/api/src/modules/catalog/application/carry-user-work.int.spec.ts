import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { KyselyFillJobs } from '../../autofill/infrastructure/kysely-fill-jobs.js';
import { HideJob } from '../../shortlist/application/my-shortlist.js';
import { KyselyHiddenJobs } from '../../shortlist/infrastructure/kysely-hidden-jobs.js';
import {
  ListApplications,
  MoveApplication,
  SaveApplication,
} from '../../tracker/application/applications.js';
import { KyselyApplications } from '../../tracker/infrastructure/kysely-applications.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { FetchBoard } from './fetch-board.js';

// An employer edits a posting, and what users did with its job follows it. GitLab's AI Engineer
// posting (boards/__fixtures__, Greenhouse, 2026-09), served again with another title or place; a
// second Greenhouse board and a copy with another id are the same reply. Made-up users.
const url = (slug: string) =>
  `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
const AI_ENGINEER = 8556658002;
const OTHER = 8556658003;
const T0 = new Date('2026-12-01T02:00:00.000Z');
const T1 = new Date('2026-12-02T10:00:00.000Z');
const T2 = new Date('2026-12-03T02:00:00.000Z');

interface Raw {
  id: number;
  title: string;
  location: { name: string };
}
const original = (boardFixture('greenhouse-gitlab-2026-09.json') as { jobs: Raw[] }).jobs.find(
  (job) => job.id === AI_ENGINEER,
)!;
const posting = (over: Partial<Raw> = {}): Raw => ({ ...structuredClone(original), ...over });

describe('what a user did with a job follows its posting to another job', () => {
  let t: TestDatabase;
  let cards: KyselyApplications;
  let hidden: KyselyHiddenJobs;
  let boards: RecordedBoards;
  let board: string;
  let mirror: string;
  let ada: string;
  let grace: string;
  let alan: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    cards = new KyselyApplications(t.db);
    hidden = new KyselyHiddenJobs(t.db);
  });
  afterAll(async () => t?.destroy());
  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs, users restart identity cascade`.execute(
      t.db,
    );
    const { id: company_id } = await t.db
      .insertInto('companies')
      .values({ name: 'GitLab' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const newBoard = async (slug: string) =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id, ats: 'greenhouse', slug, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    board = await newBoard('gitlab');
    mirror = await newBoard('gitlab-two');
    const user = async (email: string) =>
      (await t.db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow())
        .id;
    [ada, grace, alan] = [
      await user('ada@example.com'),
      await user('grace@example.com'),
      await user('alan@example.com'),
    ];
    boards = new RecordedBoards();
  });

  /** Fetches a board that now lists these postings. */
  const fetch = async (jobs: Raw[], at = T2, slug = 'gitlab') => {
    boards.answer(url(slug), { jobs });
    const result = await new FetchBoard({
      store: new KyselyCatalogStore(t.db),
      sources: boardSources,
      http: boards,
      clock: fixedClock(at),
      aiTaggerVersion: null,
    }).execute(slug === 'gitlab' ? board : mirror);
    expect(result.outcome).not.toBe('failed');
  };
  const jobOf = async (externalId = AI_ENGINEER, boardId = board) =>
    (
      await t.db
        .selectFrom('postings')
        .select('job_id')
        .where('board_id', '=', boardId)
        .where('external_id', '=', String(externalId))
        .executeTakeFirstOrThrow()
    ).job_id!;
  const statusOf = async (id: string) =>
    (await t.db.selectFrom('jobs').select('status').where('id', '=', id).executeTakeFirstOrThrow())
      .status;

  const save = async (user: string, job: string, applied = false) => {
    expect((await new SaveApplication(cards, fixedClock(T0)).execute(user, job)).kind).toBe(
      'saved',
    );
    if (applied)
      await new MoveApplication(cards, fixedClock(T1)).execute(user, job, { stage: 'applied' });
  };
  const keep = async (user: string, job: string, answer: string) => {
    await t.db
      .insertInto('application_answers')
      .values({
        user_id: user,
        job_id: job,
        question_key: 'why us',
        question: 'Why us?',
        answer,
        updated_at: T1,
      })
      .execute();
    await t.db
      .insertInto('autofill_runs')
      .values({
        user_id: user,
        job_id: job,
        state: 'filled',
        failure: null,
        filled: 3,
        total: 4,
        needs_you: JSON.stringify(['Salary?']),
        questions: '[]',
        started_at: T1,
        updated_at: T1,
      })
      .execute();
  };
  const hide = (user: string, job: string) =>
    new HideJob(hidden, fixedClock(T1)).execute(user, job);
  const trackerOf = (user: string) => new ListApplications(cards, fixedClock(T2)).execute(user);
  const TABLES = ['applications', 'application_answers', 'autofill_runs', 'hidden_jobs'] as const;
  /** Every row users have about a job, without the job's id. */
  const rowsAt = async (job: string) =>
    Object.fromEntries(
      await Promise.all(
        TABLES.map(async (table) => {
          const { rows } = await sql<{ row: object }>`
            select to_jsonb(r) - 'job_id' as row from ${sql.table(table)} r
            where job_id = ${job} order by user_id`.execute(t.db);
          return [table, rows.map((r) => r.row)] as const;
        }),
      ),
    );
  const NOTHING = { applications: [], application_answers: [], autofill_runs: [], hidden_jobs: [] };

  it.each([
    ['title', { title: 'Staff Backend Engineer' }],
    ['place', { location: { name: 'Remote, Germany' } }],
  ])('a new %s: cards, answers, fills and "not for me" are on the new job', async (_, edit) => {
    await fetch([posting()], T0);
    const before = await jobOf();
    await save(ada, before, true);
    await keep(ada, before, 'The product.');
    await save(grace, before);
    await keep(grace, before, 'The team.');
    await hide(grace, before);
    await hide(alan, before);
    const rows = await rowsAt(before);
    expect(rows.applications).toHaveLength(2);
    expect(rows.hidden_jobs).toHaveLength(2);

    await fetch([posting(edit)]);
    const after = await jobOf();
    expect(after).not.toBe(before);
    expect(await statusOf(before)).toBe('closed');
    expect(await rowsAt(after)).toEqual(rows);
    expect(await rowsAt(before)).toEqual(NOTHING);
    expect(await trackerOf(ada)).toMatchObject([
      { jobId: after, stage: 'applied', appliedAt: T1, jobStatus: 'open', keptAnswers: 1 },
    ]);
    expect((await trackerOf(ada))[0]!.url).toContain(String(AI_ENGINEER));
    expect(await new KyselyFillJobs(t.db).find(after)).toMatchObject({ status: 'open' });
    expect(await trackerOf(grace)).toEqual([]);
    await hidden.unhide(grace, after);
    expect(await trackerOf(grace)).toMatchObject([{ jobId: after, keptAnswers: 1 }]);
  });

  it('follows each edit in turn, and a posting listed again under another title', async () => {
    await fetch([posting()], T0);
    const first = await jobOf();
    await save(ada, first, true);
    await fetch([posting({ title: 'Staff Backend Engineer' })]);
    await fetch([posting()]);
    const third = await jobOf();
    expect((await trackerOf(ada)).map((c) => c.jobId)).toEqual([third]);
    await fetch([]);
    expect(await statusOf(third)).toBe('closed');
    expect((await trackerOf(ada)).map((c) => c.jobId)).toEqual([third]);
    await fetch([posting({ title: 'Platform Engineer' })]);
    expect(await trackerOf(ada)).toMatchObject([{ jobId: await jobOf(), jobStatus: 'open' }]);
  });

  it('a user who has a card on the other job, or hid it, keeps both jobs as they are', async () => {
    const twin = { id: OTHER, title: 'Platform Engineer' };
    await fetch([posting(), posting(twin)], T0);
    const [from, to] = [await jobOf(), await jobOf(OTHER)];
    expect(from).not.toBe(to);
    await save(ada, from, true);
    await keep(ada, from, 'The first.');
    await save(ada, to);
    await keep(ada, to, 'The second.');
    await save(grace, from);
    await hide(grace, to);
    await save(alan, from);
    const all = async (user: string) =>
      (
        await sql`select job_id, stage, stage_changed_at from applications where user_id = ${user}
                  order by job_id`.execute(t.db)
      ).rows;
    const before = [await all(ada), await all(grace)];

    await fetch([posting({ title: 'Platform Engineer' }), posting(twin)]);
    expect(await jobOf()).toBe(to);
    expect(await statusOf(from)).toBe('closed');
    expect([await all(ada), await all(grace)]).toEqual(before);
    expect((await trackerOf(ada)).map((c) => c.keptAnswers)).toEqual([1, 1]);
    expect(await hidden.jobIds(grace)).toEqual([to]);
    expect((await trackerOf(alan)).map((c) => c.jobId)).toEqual([to]);
  });

  it('a job another board still lists stays open and keeps its cards', async () => {
    await fetch([posting()], T0);
    await fetch([posting()], T0, 'gitlab-two');
    const before = await jobOf();
    expect(await jobOf(AI_ENGINEER, mirror)).toBe(before);
    await save(ada, before);
    await hide(grace, before);
    const rows = await rowsAt(before);
    await fetch([posting({ title: 'Staff Backend Engineer' })]);
    expect(await jobOf()).not.toBe(before);
    expect(await statusOf(before)).toBe('open');
    expect(await rowsAt(before)).toEqual(rows);
    expect(await rowsAt(await jobOf())).toEqual(NOTHING);
  });

  it('a fetch and the user at work on the same cards take turns: no error, and nothing is lost', async () => {
    await fetch([posting()], T0);
    const before = await jobOf();
    const users = await t.db
      .insertInto('users')
      .values(Array.from({ length: 20 }, (_, i) => ({ email: `user${i}@example.com` })))
      .returning('id')
      .execute();
    for (const { id } of users) await save(id, before);
    const move = new MoveApplication(cards, fixedClock(T1));
    await Promise.all([
      fetch([posting({ title: 'Staff Backend Engineer' })]),
      ...users.map(({ id }, i) =>
        i % 2 === 0 ? move.execute(id, before, { stage: 'applied' }) : hide(id, before),
      ),
    ]);
    const after = await jobOf();
    expect(after).not.toBe(before);
    const { rows } = await sql<{ job_id: string }>`select job_id from applications`.execute(t.db);
    expect(rows).toHaveLength(users.length);
    expect(new Set(rows.map((r) => r.job_id))).toEqual(new Set([after]));
  });
});
