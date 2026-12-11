import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../../../database/database.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { KyselySpendLedger } from './kysely-spend-ledger.js';

const AT = new Date('2026-12-03T10:00:00Z');
const DAY = '2026-12-03';

// The daily cap's ledger on real Postgres: the check and the reservation happen under one per-day
// lock, so workers on separate connections can never both pass at the edge.
describe('KyselySpendLedger on real Postgres', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let ledger: KyselySpendLedger;
  let postingId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    ledger = new KyselySpendLedger(t.db);
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, catalog_ai_spend restart identity cascade`.execute(
      t.db,
    );
    const { id: companyId } = await t.db
      .insertInto('companies')
      .values({ name: 'Metabase' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { id: boardId } = await t.db
      .insertInto('boards')
      .values({ company_id: companyId, ats: 'lever', slug: 'metabase', state: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow();
    ({ id: postingId } = await t.db
      .insertInto('postings')
      .values({
        board_id: boardId,
        external_id: '5eca795c-48dd-496a-be23-2181068a5450',
        url: 'https://jobs.lever.co/metabase/5eca795c-48dd-496a-be23-2181068a5450',
        content_hash: 'v1:abc',
        verdict: 'developer',
        verdict_reason: 'data: "Analytics Engineer"',
      })
      .returning('id')
      .executeTakeFirstOrThrow());
  });

  const reserve = (capUsd: number, amountUsd = 0.005, day = DAY, l = ledger) =>
    l.reserve({ day, postingId, amountUsd, capUsd, at: AT });

  it('a reservation counts against the day until it is settled, then the reported cost does', async () => {
    const r = await reserve(1);
    expect(r).not.toBeNull();
    expect((await ledger.total(DAY)).spentUsd).toBeCloseTo(0.005, 9);

    await ledger.settle(
      r!.id,
      { costUsd: 0.0012, calls: 2, inputTokens: 5000, cachedInputTokens: 4000, outputTokens: 300 },
      new Date('2026-12-03T10:00:04Z'),
    );
    const total = await ledger.total(DAY);
    expect(total.spentUsd).toBeCloseTo(0.0012, 9);
    expect(total.calls).toBe(2);
    expect(total.postings).toBe(1);
    const row = await t.db.selectFrom('catalog_ai_spend').selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      posting_id: postingId,
      calls: 2,
      input_tokens: 5000,
      cached_input_tokens: 4000,
      output_tokens: 300,
    });
    expect(Number(row.cost_usd)).toBeCloseTo(0.0012, 9);
  });

  it('a released reservation leaves no trace on the day; a settled one stays', async () => {
    const first = await reserve(1);
    const second = await reserve(1);
    const settlement = { calls: 1, inputTokens: 10, cachedInputTokens: 0, outputTokens: 1 };
    await ledger.settle(first!.id, { costUsd: 0.001, ...settlement }, AT);
    await ledger.release(first!.id);
    await ledger.release(second!.id);
    expect(await ledger.total(DAY)).toEqual({ day: DAY, spentUsd: 0.001, postings: 1, calls: 1 });
  });

  it('a reservation that would pass the cap is refused and writes nothing', async () => {
    expect(await reserve(0.012)).not.toBeNull();
    expect(await reserve(0.012)).not.toBeNull();
    expect(await reserve(0.012)).toBeNull();
    expect(await t.db.selectFrom('catalog_ai_spend').select('id').execute()).toHaveLength(2);
  });

  it('a reservation that lands exactly on the cap is allowed', async () => {
    expect(await reserve(0.01)).not.toBeNull();
    expect(await reserve(0.01)).not.toBeNull();
    expect(await reserve(0.01)).toBeNull();
  });

  it('each UTC day has its own cap: a full day does not stop the next one', async () => {
    expect(await reserve(0.005)).not.toBeNull();
    expect(await reserve(0.005)).toBeNull();
    expect(await reserve(0.005, 0.005, '2026-12-04')).not.toBeNull();
    expect((await ledger.total('2026-12-04')).spentUsd).toBeCloseTo(0.005, 9);
  });

  it('twenty workers reserving at once on their own connections get exactly as many reservations as the cap holds', async () => {
    const pools: Database[] = Array.from({ length: 4 }, () => createDatabase(t.url, { max: 5 }));
    try {
      const ledgers = pools.map((db) => new KyselySpendLedger(db));
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => reserve(0.05, 0.005, DAY, ledgers[i % 4]!)),
      );
      expect(results.filter((r) => r !== null)).toHaveLength(10);
      expect((await ledger.total(DAY)).spentUsd).toBeCloseTo(0.05, 9);
    } finally {
      await Promise.all(pools.map((db) => db.destroy()));
    }
  });
});
