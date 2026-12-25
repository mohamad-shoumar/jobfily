import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import {
  type ModelReply,
  ModelUnavailableError,
  type TagModel,
} from '../../catalog/application/ports/tag-model.js';
import { KyselySpendLedger } from '../../catalog/infrastructure/kysely-spend-ledger.js';
import type { SeenQuestion } from '../domain/question-inventory.js';
import { KyselyQuestionCategories } from '../infrastructure/kysely-question-categories.js';
import { CategorizeQuestions, RESERVE_USD_PER_BATCH } from './categorize-questions.js';
import recorded from './question-categorizer/__fixtures__/claude-haiku-reply-2026-12-20.json' with { type: 'json' };
import { QuestionCategorizer } from './question-categorizer/categorizer.js';

// Real Postgres, repositories and use case. The model is stood in for by a real reply of Claude Haiku
// through the Claude Code CLI to eight questions of real forms (claude-haiku-reply-2026-12-20.json).

const NOW = new Date('2026-12-20T10:00:00Z');
const clock: Clock = { now: () => NOW };
const questions = recorded.questions as SeenQuestion[];
const REAL: ModelReply = recorded.reply;
/** The reported cost as the ledger keeps it: in millionths of a dollar. */
const STORED_COST = REAL.usage.costUsd!.toFixed(6);

function model(...answers: (ModelReply | Error)[]): TagModel & { calls: number } {
  const fake = {
    name: 'claude-haiku-5-5',
    calls: 0,
    complete: async () => {
      fake.calls += 1;
      const answer = answers.shift();
      if (answer === undefined) throw new Error('no more replies');
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return fake;
}

describe('categorize-questions on real Postgres', { timeout: 60_000 }, () => {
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
    await sql`truncate question_categories, catalog_ai_spend restart identity`.execute(t.db);
    await store.addSeen(questions, NOW);
  });

  const use = (tagModel: TagModel, capUsd = 1) =>
    new CategorizeQuestions({
      store,
      categorizer: new QuestionCategorizer(tagModel),
      ledger: new KyselySpendLedger(t.db),
      clock,
      capUsd,
      batchSize: questions.length,
      log: () => {},
    });
  const options = { limit: null, signal: new AbortController().signal };

  it('stores each question its category, with the version that set it and what it cost', async () => {
    const report = await use(model(REAL)).run(options);
    expect(report).toMatchObject({ stop: 'done', categorised: 8, failedBatches: 0 });
    expect(report.spentUsd).toBeCloseTo(REAL.usage.costUsd!, 6);
    const known = await store.categoriesOf(questions.map((q) => q.key));
    expect(
      known.get('what is your reason for leaving your current or most recent 3 employers'),
    ).toEqual({ category: 'why_leaving', subject: null, confident: true });
    const row = await t.db
      .selectFrom('question_categories')
      .select('set_by')
      .where('category', 'is not', null)
      .executeTakeFirstOrThrow();
    expect(row.set_by).toBe(recorded.version);
    const spend = await t.db
      .selectFrom('catalog_ai_spend')
      .select(['posting_id', 'cost_usd', 'calls'])
      .execute();
    expect(spend).toEqual([{ posting_id: null, cost_usd: STORED_COST, calls: 1 }]);
    expect(await store.countToCategorise()).toBe(0);
  });

  it('a question already categorised is not asked again', async () => {
    await use(model(REAL)).run(options);
    const again = model();
    expect((await use(again).run(options)).stop).toBe('done');
    expect(again.calls).toBe(0);
  });

  it("over the day's cap, which the catalog tagger shares, nothing is asked", async () => {
    await new KyselySpendLedger(t.db).reserve({
      day: '2026-12-20',
      postingId: null,
      amountUsd: 0.5,
      capUsd: 1,
      at: NOW,
    });
    const capped = model(REAL);
    const report = await use(capped, 0.5 + RESERVE_USD_PER_BATCH / 2).run(options);
    expect(report).toMatchObject({ stop: 'cap', categorised: 0 });
    expect(capped.calls).toBe(0);
    expect(await store.countToCategorise()).toBe(8);
  });

  it('a reply that does not read leaves its batch for the next run, and is still paid for', async () => {
    const report = await use(model({ content: 'no idea', usage: REAL.usage })).run(options);
    expect(report).toMatchObject({ categorised: 0, failedBatches: 1 });
    expect(await store.countToCategorise()).toBe(8);
    const spend = await t.db.selectFrom('catalog_ai_spend').select('cost_usd').execute();
    expect(spend).toEqual([{ cost_usd: STORED_COST }]);
  });

  it('a model nobody can use stops the run, and its reservation is taken back', async () => {
    const report = await use(model(new ModelUnavailableError('signed out'))).run(options);
    expect(report).toMatchObject({ stop: 'unavailable', reason: 'signed out' });
    expect(await t.db.selectFrom('catalog_ai_spend').select('id').execute()).toEqual([]);
  });

  it('stops at the limit, and a stop asked for before the start asks nothing', async () => {
    const limited = use(model(REAL));
    expect(await limited.plan()).toMatchObject({ toDo: 8 });
    const stopping = new AbortController();
    stopping.abort();
    const asked = model(REAL);
    expect((await use(asked).run({ limit: null, signal: stopping.signal })).stop).toBe('stopped');
    expect(asked.calls).toBe(0);
    expect((await use(model(REAL)).run({ ...options, limit: 0 })).stop).toBe('limit');
  });
});
