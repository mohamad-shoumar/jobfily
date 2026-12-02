import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { KyselyPingAnswers } from './kysely-ping-answers.js';

describe('ping answers in app_meta', () => {
  let t: TestDatabase;
  let answers: KyselyPingAnswers;

  beforeAll(async () => {
    t = await createTestDatabase();
    answers = new KyselyPingAnswers(t.db);
  });
  beforeEach(async () => {
    await t.db.deleteFrom('app_meta').execute();
  });
  afterAll(async () => {
    await t?.destroy();
  });

  const at = (second: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, second));
  const pingRows = async () => {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from app_meta where key like 'queue.ping%'`.execute(t.db);
    return rows[0]!.n;
  };

  it('keeps one row however many pings are answered, so /health reads one row, not a growing table', async () => {
    const ids = Array.from({ length: 50 }, () => randomUUID());
    for (const [i, jobId] of ids.entries()) await answers.record({ jobId, answeredAt: at(i) });

    expect(await pingRows()).toBe(1);
    expect(await answers.latest()).toEqual({ jobId: ids.at(-1), answeredAt: at(49) });
  });

  it('a late write from an older job never replaces a newer answer', async () => {
    const older = randomUUID();
    const newer = randomUUID();
    await answers.record({ jobId: newer, answeredAt: at(20) });
    await answers.record({ jobId: older, answeredAt: at(10) });

    expect(await answers.latest()).toEqual({ jobId: newer, answeredAt: at(20) });
  });

  it('recording the same job again (a retried job) changes nothing: its first answer stays', async () => {
    const jobId = randomUUID();
    await answers.record({ jobId, answeredAt: at(10) });
    await answers.record({ jobId, answeredAt: at(30) });

    expect(await answers.latest()).toEqual({ jobId, answeredAt: at(10) });
  });

  it('reads null before any ping was answered', async () => {
    expect(await answers.latest()).toBeNull();
  });
});
