import { type Kysely, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { USER_SCOPED_TABLES } from '../../../database/user-scope.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { APPLIED_HOW, CLOSED_REASONS, STAGES } from '../domain/vocabulary.js';

// Values the typed schema would never allow go through an untyped handle on the same database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
type Row = Record<string, unknown>;

const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const T0 = new Date('2026-12-03T10:00:00Z');
const BEFORE = new Date(T0.getTime() - 1);

describe('the applications table (migration 0017) on real Postgres 16', () => {
  let t: TestDatabase;
  let db: AnyDb;
  let jobId: string;
  let user: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as AnyDb;
    [{ jobId }] = (await storeTuneJobs(t.db, [{ id: CALDER, postedAt: T0, firstSeen: T0 }])) as [
      { jobId: string },
    ];
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(db);
    user = (await newUser('ada@example.com')).id;
  });

  const newUser = (email: string) =>
    db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow() as Promise<{
      id: string;
    }>;

  const insert = (overrides: Row = {}) =>
    db
      .insertInto('applications')
      .values({
        user_id: user,
        job_id: jobId,
        stage: 'saved',
        saved_at: T0,
        stage_changed_at: T0,
        ...overrides,
      })
      .execute();

  async function expectRefused(attempt: Promise<unknown>, constraint: string) {
    const error = await attempt.then(
      () => null,
      (e: unknown) => e as { constraint?: string },
    );
    expect(error?.constraint, 'the database accepted it').toBe(constraint);
  }

  /** The quoted words of a CHECK constraint, in order. */
  async function listOf(constraint: string): Promise<string[]> {
    const { rows } = await sql<{ def: string }>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = ${constraint}`.execute(
      db,
    );
    return [...rows[0]!.def.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
  }

  it('is a per-user table, guarded by userScoped (data rule 7)', () => {
    expect(USER_SCOPED_TABLES).toMatchObject({ applications: 'user_id' });
  });

  it('its CHECK lists equal the constants in the code (data rule 5)', async () => {
    expect(await listOf('applications_stage_check')).toEqual([...STAGES]);
    expect(await listOf('applications_closed_reason_check')).toEqual([...CLOSED_REASONS]);
    expect(await listOf('applications_applied_how_check')).toEqual([...APPLIED_HOW]);
  });

  it('holds one card per user and job; two users may each have the same job', async () => {
    await insert();
    await expectRefused(insert(), 'applications_pkey');
    await insert({ user_id: (await newUser('grace@example.com')).id });
    await expectRefused(insert({ job_id: '999999999' }), 'applications_job_id_fkey');
  });

  it('has a reason when closed and only then', async () => {
    await expectRefused(insert({ stage: 'closed' }), 'applications_closed_check');
    await expectRefused(insert({ closed_reason: 'no_reply' }), 'applications_closed_check');
    await insert({ stage: 'closed', closed_reason: 'not_interested' });
  });

  it('an applied card says when and how; no other stage has to', async () => {
    const how = { applied_at: T0, applied_how: 'by_hand' };
    await expectRefused(insert({ stage: 'applied' }), 'applications_applied_stage_check');
    await expectRefused(insert({ applied_at: T0 }), 'applications_applied_check');
    await expectRefused(
      insert({ stage: 'applied', ...how, applied_at: BEFORE }),
      'applications_times_check',
    );
    await insert({ stage: 'applied', ...how });
    await db.deleteFrom('applications').execute();
    await insert({ stage: 'interviewing' });
  });

  it('deleting the user deletes the card, its answers and its Autofill run (data rule 1)', async () => {
    await insert();
    await db
      .insertInto('application_answers')
      .values({
        user_id: user,
        job_id: jobId,
        question_key: 'why us',
        question: 'Why us?',
        answer: 'The product.',
        updated_at: T0,
      })
      .execute();
    await db
      .insertInto('autofill_runs')
      .values({
        user_id: user,
        job_id: jobId,
        state: 'filling',
        filled: 0,
        total: 0,
        started_at: T0,
        updated_at: T0,
      })
      .execute();
    await db.deleteFrom('users').where('id', '=', user).execute();
    for (const table of ['applications', 'application_answers', 'autofill_runs'])
      expect(await db.selectFrom(table).selectAll().execute(), table).toEqual([]);
  });
});
