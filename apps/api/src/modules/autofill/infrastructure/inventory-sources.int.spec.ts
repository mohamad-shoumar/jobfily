import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { openSiteJobs, runQuestions } from './inventory-sources.js';

// Real postings of the tagger's tune split, and made-up users.
const STRIPE = 'greenhouse:stripe:8243615';
const CAPCO = 'greenhouse:capco:8268408';
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const DAY = new Date('2026-12-10T00:00:00Z');

describe('where the inventory of form questions comes from, on real Postgres 16', () => {
  let t: TestDatabase;
  let jobs: string[];

  beforeAll(async () => {
    t = await createTestDatabase();
    jobs = (
      await storeTuneJobs(t.db, [
        { id: STRIPE, postedAt: DAY, firstSeen: DAY },
        { id: CAPCO, postedAt: DAY, firstSeen: DAY, status: 'closed' },
        { id: CALDER, postedAt: DAY, firstSeen: DAY },
      ])
    ).map((j) => j.jobId);
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it("the questions every user's last fills saw, and nothing of who saw them", async () => {
    const { rows } = await sql<{ id: string }>`
      insert into users (email) values ('sam@example.com'), ('alex@example.com') returning id`.execute(
      t.db,
    );
    const asked = (question: string) => ({ question, kind: 'text', required: false, options: [] });
    for (const [i, user] of rows.entries()) {
      await sql`insert into applications (user_id, job_id, stage, saved_at, stage_changed_at)
        values (${user.id}, ${jobs[0]}, 'saved', ${DAY}, ${DAY})`.execute(t.db);
      await sql`insert into autofill_runs (user_id, job_id, state, filled, total, needs_you,
          questions, started_at, updated_at)
        values (${user.id}, ${jobs[0]}, 'filled', 1, 2, '[]',
          ${JSON.stringify([asked(`Question ${i}`), { not: 'a question' }])}::jsonb, ${DAY}, ${DAY})`.execute(
        t.db,
      );
    }
    const questions = await runQuestions(t.db);
    expect(questions.map((q) => q.question).sort()).toEqual(['Question 0', 'Question 1']);
    expect(JSON.stringify(questions)).not.toContain('example.com');
  });

  it('open developer postings on the job sites that say what their forms ask, one per board', async () => {
    const found = await openSiteJobs(t.db, 10);
    expect(found.map((j) => [j.ats, j.boardSlug])).toEqual([['greenhouse', 'stripe']]);
    expect(await openSiteJobs(t.db, 0)).toEqual([]);
  });
});
