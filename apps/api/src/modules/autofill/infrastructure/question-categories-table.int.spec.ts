import { QUESTION_KINDS } from '@jobfily/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import type { SeenQuestion } from '../domain/question-inventory.js';
import { KyselyQuestionCategories } from './kysely-question-categories.js';

const T1 = new Date('2026-12-20T10:00:00Z');
const T2 = new Date('2026-12-21T10:00:00Z');
const seen = (key: string, options: string[] = []): SeenQuestion => ({
  key,
  question: `${key}?`,
  kind: options.length > 0 ? 'choice' : 'text',
  options,
});
const CHECK = '23514';

describe('question_categories (migration 0022) on real Postgres 16', () => {
  let t: TestDatabase;
  let store: KyselyQuestionCategories;

  beforeAll(async () => {
    t = await createTestDatabase();
    store = new KyselyQuestionCategories(t.db);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate question_categories`.execute(t.db);
  });

  const insert = (values: Record<string, unknown>) => {
    const row = {
      question_key: 'q',
      question: 'Q?',
      kind: 'text',
      options: '[]',
      first_seen_at: T1,
      category: null,
      subject: null,
      confident: null,
      set_by: null,
      categorized_at: null,
      ...values,
    };
    return sql`insert into question_categories (question_key, question, kind, options, first_seen_at,
        category, subject, confident, set_by, categorized_at)
      values (${row.question_key}, ${row.question}, ${row.kind}, ${row.options}::jsonb,
        ${row.first_seen_at}, ${row.category}, ${row.subject}, ${row.confident}, ${row.set_by},
        ${row.categorized_at})`
      .execute(t.db)
      .then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      );
  };

  it('its kinds are the kinds of a form question', async () => {
    for (const kind of QUESTION_KINDS) {
      await sql`truncate question_categories`.execute(t.db);
      expect(await insert({ kind })).toBe('accepted');
    }
    expect(await insert({ kind: 'essay' })).toBe(CHECK);
  });

  it('a category is set with who set it, when, and whether it is sure; or none of them', async () => {
    const set = { category: 'why_leaving', confident: true, set_by: 'v1', categorized_at: T2 };
    expect(await insert({ ...set, category: null })).toBe(CHECK);
    expect(await insert({ ...set, set_by: null })).toBe(CHECK);
    expect(await insert({ ...set, confident: null })).toBe(CHECK);
    expect(await insert({ subject: 'python' })).toBe(CHECK);
    expect(await insert({ ...set, category: 'Not An Id' })).toBe(CHECK);
    expect(await insert({ options: '{}' })).toBe(CHECK);
    expect(await insert({ question_key: '' })).toBe(CHECK);
    expect(await insert(set)).toBe('accepted');
  });

  it('a category id is not a fixed list: one added later is stored without a migration', async () => {
    expect(
      await insert({ category: 'a_new_one', confident: false, set_by: 'v9', categorized_at: T2 }),
    ).toBe('accepted');
  });

  it('adds a question once, whoever sees it again', async () => {
    expect(await store.addSeen([seen('a'), seen('b')], T1)).toBe(2);
    expect(await store.addSeen([seen('b', ['Yes', 'No']), seen('c')], T2)).toBe(1);
    const rows = await t.db
      .selectFrom('question_categories')
      .select(['question_key', 'first_seen_at', 'options'])
      .orderBy('question_key')
      .execute();
    expect(rows.map((r) => [r.question_key, r.first_seen_at.toISOString()])).toEqual([
      ['a', T1.toISOString()],
      ['b', T1.toISOString()],
      ['c', T2.toISOString()],
    ]);
  });

  it('gives the questions still to categorise in key order, after a key, a page at a time', async () => {
    await store.addSeen([seen('c'), seen('a'), seen('b', ['Yes', 'No']), seen('d')], T1);
    await store.save([{ key: 'b', category: 'email', subject: null, confident: true }], 'v1', T2);
    expect((await store.toCategorise(null, 2)).map((q) => q.key)).toEqual(['a', 'c']);
    expect((await store.toCategorise('c', 10)).map((q) => q.key)).toEqual(['d']);
    expect(await store.countToCategorise()).toBe(3);
    const [first] = await store.toCategorise(null, 1);
    expect(first).toEqual(seen('a'));
  });

  it('keeps what a categorisation said, and reads it back by key', async () => {
    await store.addSeen([seen('years with go'), seen('why leaving'), seen('odd')], T1);
    await store.save(
      [
        { key: 'years with go', category: 'years_experience', subject: 'go', confident: true },
        { key: 'why leaving', category: 'why_leaving', subject: null, confident: true },
      ],
      'questions-v1',
      T2,
    );
    const known = await store.categoriesOf(['years with go', 'why leaving', 'odd', 'never seen']);
    expect(Object.fromEntries(known)).toEqual({
      'years with go': { category: 'years_experience', subject: 'go', confident: true },
      'why leaving': { category: 'why_leaving', subject: null, confident: true },
    });
    const row = await t.db
      .selectFrom('question_categories')
      .selectAll()
      .where('question_key', '=', 'why leaving')
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ set_by: 'questions-v1', categorized_at: T2 });
    expect(await store.counts()).toEqual({ seen: 3, categorised: 2, confident: 2, unknown: 0 });
  });

  it('a stored id taken off the list since reads as unknown', async () => {
    await insert({
      question_key: 'old',
      category: 'a_removed_one',
      confident: true,
      set_by: 'v0',
      categorized_at: T1,
    });
    expect((await store.categoriesOf(['old'])).get('old')).toEqual({
      category: 'unknown',
      subject: null,
      confident: false,
    });
  });
});
