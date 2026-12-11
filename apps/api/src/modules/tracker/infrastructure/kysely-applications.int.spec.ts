import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs, type StoredTuneJob } from '../../../testing/tune-catalog.js';
import { HideJob } from '../../shortlist/application/my-shortlist.js';
import { KyselyHiddenJobs } from '../../shortlist/infrastructure/kysely-hidden-jobs.js';
import {
  GetApplication,
  ListApplications,
  MoveApplication,
  PageApplications,
  RemoveApplication,
  SaveApplication,
  StandingOfJobs,
} from '../application/applications.js';
import type { Move } from '../domain/card.js';
import { MarkApplied } from '../application/mark-applied.js';
import { KyselyApplications } from './kysely-applications.js';

// The tracker's use cases on their real repository and real Postgres. Real tune postings
// (evals/tagger/tune.json) stored as the catalog stores them; made-up users.
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22';
const BUZZ = 'greenhouse:buzzsolutions:5480960008';
const T0 = new Date('2026-12-03T10:00:00.000Z');
const T1 = new Date('2026-12-04T10:00:00.000Z');
const T2 = new Date('2026-12-05T10:00:00.000Z');
const NO_SUCH_USER = '6f1c1d2e-0000-4000-8000-000000000001';

describe('the tracker in Postgres (data rule 7)', () => {
  let t: TestDatabase;
  let store: KyselyApplications;
  let calder: StoredTuneJob;
  let surfshark: StoredTuneJob;
  let gone: StoredTuneJob;
  let ada: string;
  let grace: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    [calder, surfshark, gone] = (await storeTuneJobs(t.db, [
      // Listed twice: the link is the lead posting's, the one tagged last, as on the shortlist.
      {
        id: CALDER,
        postedAt: T0,
        firstSeen: T0,
        reposts: [
          { postedAt: T1, firstSeen: T1 },
          { postedAt: T2, firstSeen: T2, closed: true },
        ],
      },
      { id: SURFSHARK, postedAt: T0, firstSeen: T0 },
      { id: BUZZ, postedAt: T0, firstSeen: T0, status: 'closed' },
    ])) as [StoredTuneJob, StoredTuneJob, StoredTuneJob];
    store = new KyselyApplications(t.db);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(t.db);
    const user = (email: string) =>
      t.db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();
    ada = (await user('ada@example.com')).id;
    grace = (await user('grace@example.com')).id;
  });

  const save = (userId: string, jobId: string, at = T0) =>
    new SaveApplication(store, fixedClock(at)).execute(userId, jobId);
  const move = (userId: string, jobId: string, to: Move, at = T1) =>
    new MoveApplication(store, fixedClock(at)).execute(userId, jobId, to);
  const remove = (userId: string, jobId: string) =>
    new RemoveApplication(store).execute(userId, jobId);
  const list = (userId: string, at = T2) =>
    new ListApplications(store, fixedClock(at)).execute(userId);
  const get = (userId: string, jobId: string, at = T2) =>
    new GetApplication(store, fixedClock(at)).execute(userId, jobId);

  const answer = (userId: string, jobId: string, question: string, text: string, at = T0) =>
    t.db
      .insertInto('application_answers')
      .values({
        user_id: userId,
        job_id: jobId,
        question_key: question.toLowerCase(),
        question,
        answer: text,
        updated_at: at,
      })
      .execute();
  const run = (userId: string, jobId: string, updatedAt: Date) =>
    t.db
      .insertInto('autofill_runs')
      .values({
        user_id: userId,
        job_id: jobId,
        state: 'filling',
        failure: null,
        filled: 3,
        total: 7,
        needs_you: JSON.stringify(['Notice period?']),
        started_at: T0,
        updated_at: updatedAt,
      })
      .execute();

  it('a saved job is a card with its title, company, link and tags', async () => {
    const saved = await save(ada, calder.jobId);
    expect(saved).toEqual({
      kind: 'saved',
      application: {
        jobId: calder.jobId,
        title: calder.title,
        company: 'calder',
        url: `${calder.url}#repost-1`,
        jobStatus: 'open',
        arrangement: calder.tags.arrangement,
        countries: calder.tags.countries,
        stage: 'saved',
        closedReason: null,
        savedAt: T0,
        appliedAt: null,
        appliedHow: null,
        stageChangedAt: T0,
        autofill: null,
        keptAnswers: 0,
      },
    });
    expect(await list(ada)).toEqual([(saved as { application: unknown }).application]);
  });

  it('a job whose posting is gone keeps its card, with no link', async () => {
    await save(ada, gone.jobId);
    expect(await get(ada, gone.jobId)).toMatchObject({
      title: gone.title,
      url: null,
      jobStatus: 'closed',
    });
  });

  it('saving again changes nothing, whatever stage the card is in', async () => {
    await save(ada, calder.jobId, T0);
    await move(ada, calder.jobId, { stage: 'interviewing' }, T1);
    expect(await save(ada, calder.jobId, T2)).toMatchObject({
      kind: 'saved',
      application: { stage: 'interviewing', savedAt: T0, stageChangedAt: T1 },
    });
  });

  it('a job or a user that does not exist is not found, and nothing is saved', async () => {
    for (const id of ['999999999', 'abc', '0', '-1', '99999999999999999999'])
      expect(await save(ada, id), id).toEqual({ kind: 'not_found' });
    expect(await save(NO_SUCH_USER, calder.jobId)).toEqual({ kind: 'not_found' });
    expect(await save('not-a-uuid', calder.jobId)).toEqual({ kind: 'not_found' });
    expect(await t.db.selectFrom('applications').selectAll().execute()).toEqual([]);
  });

  it('a move writes the stage, and the first move to applied when and how', async () => {
    await save(ada, calder.jobId, T0);
    const moved = await move(ada, calder.jobId, { stage: 'applied', appliedHow: 'extension' }, T1);
    expect(moved).toMatchObject({
      kind: 'moved',
      application: {
        stage: 'applied',
        appliedAt: T1,
        appliedHow: 'extension',
        stageChangedAt: T1,
        savedAt: T0,
      },
    });
    await move(ada, calder.jobId, { stage: 'closed', closedReason: 'no_reply' }, T2);
    expect(await get(ada, calder.jobId)).toMatchObject({
      stage: 'closed',
      closedReason: 'no_reply',
      appliedAt: T1,
      stageChangedAt: T2,
    });
  });

  it('a move to the stage the card is in does not write the row (data rule 3)', async () => {
    await save(ada, calder.jobId, T0);
    const version = () =>
      sql<{ xmin: string }>`select xmin::text from applications`.execute(t.db).then((r) => r.rows);
    const before = await version();
    expect(await move(ada, calder.jobId, { stage: 'saved' }, T1)).toMatchObject({
      kind: 'moved',
      application: { stageChangedAt: T0 },
    });
    expect(await version()).toEqual(before);
  });

  it('two moves at once take turns: one first-applied date is kept', async () => {
    await save(ada, calder.jobId, T0);
    await Promise.all([
      move(ada, calder.jobId, { stage: 'applied', appliedHow: 'extension' }, T1),
      move(ada, calder.jobId, { stage: 'applied', appliedHow: 'by_hand' }, T1),
      move(ada, calder.jobId, { stage: 'interviewing' }, T1),
    ]);
    const card = (await get(ada, calder.jobId))!;
    expect(card.appliedAt).toEqual(T1);
    expect(['applied', 'interviewing']).toContain(card.stage);
  });

  it('lists the last changed first', async () => {
    await save(ada, calder.jobId, T0);
    await save(ada, surfshark.jobId, T1);
    expect((await list(ada)).map((c) => c.jobId)).toEqual([surfshark.jobId, calder.jobId]);
    await move(ada, calder.jobId, { stage: 'applied' }, T2);
    expect((await list(ada)).map((c) => c.jobId)).toEqual([calder.jobId, surfshark.jobId]);
  });

  it('each card has the number of its own answers, never their text, and its own Autofill run', async () => {
    await save(ada, calder.jobId, T0);
    await save(ada, surfshark.jobId, T0);
    await answer(ada, calder.jobId, 'Why us?', 'The product.', T1);
    await answer(ada, calder.jobId, 'Cover letter', 'Dear team,');
    await run(ada, calder.jobId, T2);
    const cards = new Map((await list(ada)).map((c) => [c.jobId, c]));
    expect(cards.get(calder.jobId)).toMatchObject({
      keptAnswers: 2,
      autofill: {
        state: 'filling',
        failure: null,
        filled: 3,
        total: 7,
        needsYou: ['Notice period?'],
        startedAt: T0,
        updatedAt: T2,
      },
    });
    expect(cards.get(surfshark.jobId)).toMatchObject({ keptAnswers: 0, autofill: null });
    expect(JSON.stringify(await list(ada))).not.toContain('The product.');
  });

  it('gives a page of the board, and how many cards each stage has in all', async () => {
    const page = (userId: string, args: { stage?: Move['stage']; limit: number; offset: number }) =>
      new PageApplications(store, fixedClock(T2)).execute(userId, args);
    await save(ada, calder.jobId, T0);
    await save(ada, surfshark.jobId, T1);
    await save(ada, gone.jobId, T2);
    await move(ada, gone.jobId, { stage: 'applied' }, T2);
    await answer(ada, calder.jobId, 'Why us?', 'The product.');
    await save(grace, calder.jobId, T0);
    const first = await page(ada, { limit: 2, offset: 0 });
    expect(first.counts).toEqual({ saved: 2, applied: 1 });
    expect(first.applications.map((c) => c.jobId)).toEqual([gone.jobId, surfshark.jobId]);
    const last = await page(ada, { stage: 'saved', limit: 2, offset: 1 });
    expect(last.counts).toEqual({ saved: 2, applied: 1 });
    expect(last.applications).toMatchObject([{ jobId: calder.jobId, keptAnswers: 1 }]);
    expect(await page(ada, { limit: 2, offset: 9 })).toMatchObject({ applications: [] });
    expect(await page('not-a-uuid', { limit: 2, offset: 0 })).toEqual({
      counts: {},
      applications: [],
    });
  });

  it('a user keeps at most 2,000 cards; one already there still saves, and removing one makes room', async () => {
    const { company_id } = await t.db
      .selectFrom('jobs')
      .select('company_id')
      .where('id', '=', calder.jobId)
      .executeTakeFirstOrThrow();
    await sql`
      with many as (
        insert into jobs (company_id, title, status, role, dedup_key, tagger_version)
        select ${company_id}, 'Engineer', 'closed', 'backend', 'many-' || n, 'test'
        from generate_series(1, 1999) n
        returning id
      )
      insert into applications (user_id, job_id, stage, saved_at, stage_changed_at)
      select ${ada}, id, 'saved', ${T0}, ${T0} from many`.execute(t.db);
    expect((await save(ada, calder.jobId)).kind).toBe('saved');
    expect(await save(ada, surfshark.jobId)).toEqual({ kind: 'too_many' });
    expect((await save(ada, calder.jobId)).kind).toBe('saved');
    expect((await save(grace, surfshark.jobId)).kind).toBe('saved');
    expect(await remove(ada, calder.jobId)).toBe('removed');
    expect((await save(ada, surfshark.jobId)).kind).toBe('saved');
  });

  it('an Autofill silent for two minutes is shown as timed out, and the row is not written', async () => {
    await save(ada, calder.jobId, T0);
    await run(ada, calder.jobId, T1);
    const late = new Date(T1.getTime() + 120_000);
    const timedOut = { state: 'failed', failure: 'timed_out', filled: 3, updatedAt: T1 };
    expect((await get(ada, calder.jobId, T1))!.autofill!.state).toBe('filling');
    expect((await get(ada, calder.jobId, late))!.autofill).toMatchObject(timedOut);
    expect((await list(ada, late))[0]!.autofill).toMatchObject(timedOut);
    const row = await t.db.selectFrom('autofill_runs').select('state').executeTakeFirstOrThrow();
    expect(row.state).toBe('filling');
  });

  it('removing a card removes its answers and its run; a card that is not there is not found', async () => {
    await save(ada, calder.jobId);
    await answer(ada, calder.jobId, 'Why us?', 'The product.');
    await run(ada, calder.jobId, T0);
    expect(await remove(ada, calder.jobId)).toBe('removed');
    for (const table of ['applications', 'application_answers', 'autofill_runs'] as const)
      expect(await t.db.selectFrom(table).selectAll().execute(), table).toEqual([]);
    expect(await remove(ada, calder.jobId)).toBe('not_found');
    expect(await remove(ada, 'abc')).toBe('not_found');
  });

  it("no one reads, moves or removes another user's card", async () => {
    await save(ada, calder.jobId, T0);
    await answer(ada, calder.jobId, 'Why us?', 'The product.');
    expect(await list(grace)).toEqual([]);
    expect(await get(grace, calder.jobId)).toBeNull();
    expect(await move(grace, calder.jobId, { stage: 'closed' })).toEqual({ kind: 'not_found' });
    expect(await remove(grace, calder.jobId)).toBe('not_found');
    await save(grace, calder.jobId, T1);
    await move(grace, calder.jobId, { stage: 'rejected' }, T2);
    expect((await get(grace, calder.jobId))!.keptAnswers).toBe(0);
    expect(await get(ada, calder.jobId)).toMatchObject({ stage: 'saved', stageChangedAt: T0 });
    expect((await get(ada, calder.jobId))!.keptAnswers).toBe(1);
  });

  it('says where the jobs asked about stand, and how many answers each card holds, the user’s own only', async () => {
    const standing = new StandingOfJobs(store);
    await save(ada, calder.jobId);
    await save(ada, gone.jobId);
    await move(ada, calder.jobId, { stage: 'applied' });
    await answer(ada, calder.jobId, 'Why us?', 'The product.');
    await save(grace, surfshark.jobId);
    expect(await standing.execute(ada, [calder.jobId, surfshark.jobId])).toEqual(
      new Map([[calder.jobId, { stage: 'applied', keptAnswers: 1 }]]),
    );
    expect(await standing.execute(ada, [])).toEqual(new Map());
  });

  describe('hidden jobs ("not for me") never enter the tracker', () => {
    let hidden: KyselyHiddenJobs;
    const hide = (userId: string, jobId: string, at = T1) =>
      new HideJob(hidden, fixedClock(at)).execute(userId, jobId);
    beforeAll(() => {
      hidden = new KyselyHiddenJobs(t.db);
    });

    it('a job the user hid is not saved, and is once they show it again', async () => {
      await hide(ada, calder.jobId);
      expect(await save(ada, calder.jobId)).toEqual({ kind: 'hidden' });
      expect(await list(ada)).toEqual([]);
      expect((await save(grace, calder.jobId)).kind).toBe('saved');
      await hidden.unhide(ada, calder.jobId);
      expect(await list(ada)).toEqual([]);
      expect((await save(ada, calder.jobId)).kind).toBe('saved');
    });

    it('hiding a job takes its saved card off the tracker, and showing it again brings all of it back', async () => {
      await save(ada, calder.jobId);
      await answer(ada, calder.jobId, 'Why us?', 'The product.');
      await run(ada, calder.jobId, T1);
      await save(ada, surfshark.jobId);
      await save(grace, calder.jobId);
      const before = await list(ada);
      expect(await hide(ada, calder.jobId)).toBe('hidden');
      expect((await list(ada)).map((c) => c.jobId)).toEqual([surfshark.jobId]);
      expect(await get(ada, calder.jobId)).toBeNull();
      expect((await list(grace)).map((c) => c.jobId)).toEqual([calder.jobId]);
      await hidden.unhide(ada, calder.jobId);
      expect(await list(ada)).toEqual(before);
    });

    it('while a job is hidden, nothing finds its saved card, and nothing changes it', async () => {
      await save(ada, calder.jobId);
      await hide(ada, calder.jobId);
      expect(await save(ada, calder.jobId)).toEqual({ kind: 'hidden' });
      expect(await move(ada, calder.jobId, { stage: 'applied' })).toEqual({ kind: 'not_found' });
      expect(await remove(ada, calder.jobId)).toBe('not_found');
      const marked = new MarkApplied(store, fixedClock(T2));
      expect(await marked.execute(ada, calder.jobId, 'extension')).toBe('hidden');
      expect(await new StandingOfJobs(store).execute(ada, [calder.jobId])).toEqual(new Map());
      await hidden.unhide(ada, calder.jobId);
      expect(await get(ada, calder.jobId)).toMatchObject({ stage: 'saved', stageChangedAt: T0 });
    });

    it('a saved card of a hidden job is not on the board, nor counted on it, until the job is shown again', async () => {
      for (const job of [calder, surfshark]) await save(ada, job.jobId);
      await move(ada, surfshark.jobId, { stage: 'applied' });
      await t.db
        .insertInto('hidden_jobs')
        .values([calder, surfshark].map((j) => ({ user_id: ada, job_id: j.jobId, created_at: T1 })))
        .execute();
      const page = () =>
        new PageApplications(store, fixedClock(T2)).execute(ada, { limit: 9, offset: 0 });
      expect((await list(ada)).map((c) => c.stage)).toEqual(['applied']);
      expect(await page()).toMatchObject({ counts: { applied: 1 }, applications: [{}] });
      await hidden.unhide(ada, calder.jobId);
      expect((await list(ada)).map((c) => c.stage)).toEqual(['applied', 'saved']);
      expect((await page()).counts).toEqual({ applied: 1, saved: 1 });
    });

    it('a card past saved stays when its job is hidden, and saving it again still finds it', async () => {
      await save(ada, calder.jobId);
      await move(ada, calder.jobId, { stage: 'applied' });
      await hide(ada, calder.jobId);
      expect((await list(ada)).map((c) => c.stage)).toEqual(['applied']);
      expect((await save(ada, calder.jobId)).kind).toBe('saved');
    });

    it('a hide and a save at the same moment never leave a hidden job on the tracker', async () => {
      const users = await t.db
        .insertInto('users')
        .values(Array.from({ length: 40 }, (_, i) => ({ email: `race${i}@example.com` })))
        .returning('id')
        .execute();
      await Promise.all(
        users.flatMap(({ id }, i) =>
          i % 2 === 0
            ? [save(id, calder.jobId), hide(id, calder.jobId)]
            : [hide(id, calder.jobId), save(id, calder.jobId)],
        ),
      );
      const rows = await t.db.selectFrom('hidden_jobs').select('user_id').execute();
      expect(rows).toHaveLength(users.length);
      for (const { id } of users) expect(await list(id)).toEqual([]);
    });
  });
});
