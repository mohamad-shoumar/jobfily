import { type WorkEntry, WorkHistory } from '@jobfily/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { SaveWorkHistory } from '../application/work-history.js';
import { KyselyWorkHistories } from './kysely-work-histories.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');
const CHECK = '23514';

describe('work_histories (migration 0018) on real Postgres 16', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(t.db);
  });

  const newUser = async (email: string) =>
    (
      await t.db
        .insertInto('users')
        .values({ email } as never)
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  const codeOf = (attempt: Promise<unknown>) =>
    attempt.then(
      () => 'accepted',
      (e: { code?: string }) => e.code,
    );

  it('refuses anything but a list, and a list over its size', async () => {
    const id = await newUser('sam@example.com');
    const insert = (work: string, education = '[]') =>
      codeOf(
        sql`insert into work_histories (user_id, work, education, updated_at)
          values (${id}, ${work}, ${education}, ${T1})`.execute(t.db),
      );
    expect(await insert('{}')).toBe(CHECK);
    expect(await insert('[]', '"school"')).toBe(CHECK);
    expect(await insert(JSON.stringify(['x'.repeat(262_200)]))).toBe(CHECK);
    expect(await insert('[]', JSON.stringify(['x'.repeat(65_600)]))).toBe(CHECK);
    expect(await insert('[]')).toBe('accepted');
  });

  it('keeps one history per user, replaced whole, entries in the order saved', async () => {
    const store = new KyselyWorkHistories(t.db);
    const sam = await newUser('sam@example.com');
    const alex = await newUser('alex@example.com');
    expect(await store.find(sam)).toBeNull();
    const first = WorkHistory.parse({
      work: [
        { company: 'Example Labs', title: 'Developer', start: '2022-03', current: true },
        { company: 'Sample "Systems"', title: 'Intern', description: 'One\nTwo' },
      ],
      education: [{ school: 'University of Example' }],
    });
    await store.save(sam, { ...first, updatedAt: T1 });
    await store.save(alex, { work: [], education: [], updatedAt: T1 });
    expect(await store.find(sam)).toEqual({ ...first, updatedAt: T1 });
    await store.save(sam, { work: [...first.work].reverse(), education: [], updatedAt: T2 });
    expect(await store.find(sam)).toEqual({
      work: [...first.work].reverse(),
      education: [],
      updatedAt: T2,
    });
    expect((await store.find(alex))!.updatedAt).toEqual(T1);
  });

  it('the longest history the use case accepts fits the table, however its text is escaped', async () => {
    const sam = await newUser('sam@example.com');
    const save = new SaveWorkHistory(new KyselyWorkHistories(t.db), fixedClock(T1));
    // A quote takes two characters in JSON, so 29 entries full of them pass the limit: the last one
    // is cut until the use case takes it.
    const entry = (quotes: number): WorkEntry => ({
      company: '"'.repeat(150),
      title: '"'.repeat(150),
      location: '"'.repeat(150),
      start: null,
      end: null,
      current: false,
      description: '"'.repeat(quotes),
    });
    const history = (last: number) => ({
      work: [...Array.from({ length: 28 }, () => entry(4000)), entry(4), entry(last)],
      education: [],
    });
    let longest = 4000;
    while (longest > 0 && 'refused' in (await save.execute(sam, history(longest)))) longest -= 1;
    expect(longest).toBeGreaterThan(0);
    expect(longest).toBeLessThan(4000);
    expect((await new KyselyWorkHistories(t.db).find(sam))!.work).toHaveLength(30);
  });

  it('an id that is no user id finds nothing, without asking the database', async () => {
    expect(await new KyselyWorkHistories(t.db).find('not-a-uuid')).toBeNull();
  });
});
