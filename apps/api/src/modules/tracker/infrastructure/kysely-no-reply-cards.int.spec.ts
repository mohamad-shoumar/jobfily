import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { CloseNoReply } from '../application/close-no-reply.js';
import { moveCard } from '../domain/card.js';
import type { Stage } from '../domain/vocabulary.js';
import { KyselyApplications } from './kysely-applications.js';
import { KyselyNoReplyCards } from './kysely-no-reply-cards.js';

const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const NOW = new Date('2026-12-10T05:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

describe('the daily close of Applied cards with no reply, across users, on real Postgres', () => {
  let t: TestDatabase;
  let jobId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    const [job] = await storeTuneJobs(t.db, [
      { id: CALDER, postedAt: daysAgo(90), firstSeen: daysAgo(90) },
    ]);
    jobId = job!.jobId;
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(t.db);
  });

  /** A card of a new made-up user, applied 60 days ago and last changed at `changedAt`. */
  async function card(email: string, changedAt: Date, stage: Stage = 'applied'): Promise<string> {
    const { id } = await t.db
      .insertInto('users')
      .values({ email })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('applications')
      .values({
        user_id: id,
        job_id: jobId,
        stage,
        closed_reason: stage === 'closed' ? 'not_interested' : null,
        saved_at: daysAgo(60),
        applied_at: daysAgo(60),
        applied_how: 'by_hand',
        stage_changed_at: changedAt,
      })
      .execute();
    return id;
  }
  const rowOf = (userId: string) =>
    t.db
      .selectFrom('applications')
      .select(['stage', 'closed_reason', 'stage_changed_at', 'applied_at'])
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow();
  const close = (batchSize = 1000, at = NOW) =>
    new CloseNoReply(new KyselyNoReplyCards(t.db), fixedClock(at), { batchSize }).execute();

  it('closes cards unchanged for 30 days, of every user, and keeps when they applied', async () => {
    const ada = await card('ada@example.com', daysAgo(30));
    const grace = await card('grace@example.com', daysAgo(45));
    const fresh = await card('alan@example.com', new Date(daysAgo(30).getTime() + 1));
    expect(await close()).toBe(2);
    for (const user of [ada, grace])
      expect(await rowOf(user)).toEqual({
        stage: 'closed',
        closed_reason: 'no_reply',
        stage_changed_at: NOW,
        applied_at: daysAgo(60),
      });
    expect(await rowOf(fresh)).toMatchObject({ stage: 'applied' });
  });

  it('touches no card in another stage, however old', async () => {
    const stages: Stage[] = ['saved', 'interviewing', 'offer', 'rejected', 'closed'];
    for (const stage of stages) await card(`${stage}@example.com`, daysAgo(50), stage);
    expect(await close()).toBe(0);
    const rows = await t.db.selectFrom('applications').select(['stage', 'closed_reason']).execute();
    expect(rows.map((r) => r.stage).sort()).toEqual([...stages].sort());
    expect(rows.some((r) => r.closed_reason === 'no_reply')).toBe(false);
  });

  it('works through more cards than one batch holds, and a second run finds none', async () => {
    for (let i = 0; i < 7; i++) await card(`user${i}@example.com`, daysAgo(31 + i));
    expect(await close(3)).toBe(7);
    expect(await close(3)).toBe(0);
  });

  it('a card the user moves while the job runs keeps the move', async () => {
    const ada = await card('ada@example.com', daysAgo(40));
    let moved!: () => void;
    const held = new Promise<void>((resolve) => (moved = resolve));
    const store = new KyselyApplications(t.db);
    // The user's change is written but not yet committed when the daily job reads the card.
    const userMove = t.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('applications')
        .set({ stage: 'interviewing', stage_changed_at: NOW })
        .where('user_id', '=', ada)
        .execute();
      moved();
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await held;
    const [count] = await Promise.all([close(), userMove]);
    expect(count).toBe(0);
    expect(await rowOf(ada)).toMatchObject({ stage: 'interviewing', closed_reason: null });
    // And it can be brought back by hand after a close: the reply came after all.
    await store.change(ada, jobId, (c) => moveCard(c, { stage: 'applied' }, NOW));
    expect(await close(1000, new Date(NOW.getTime() + 29 * DAY))).toBe(0);
    expect(await close(1000, new Date(NOW.getTime() + 30 * DAY))).toBe(1);
  });
});
