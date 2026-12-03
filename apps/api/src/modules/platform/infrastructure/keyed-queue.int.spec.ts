import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { sqlRunner } from '../../../database/sql-runner.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PgBossJobQueue } from './pg-boss-job-queue.js';

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`nothing after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** A promise and the function that settles it, to hold a handler until the test lets it go. */
function latch(): { wait: Promise<void>; open: () => void } {
  let open = () => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}

interface JobRow {
  id: string;
  state: string;
  singleton_key: string | null;
  start_after: Date;
}

// Real pg-boss on real Postgres: keyed queues (one waiting and one running job per key), sends that
// commit with the caller's transaction (ADR 003), and several jobs of one queue at once.
describe('keyed queues on real pg-boss', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let queue: PgBossJobQueue;
  let n = 0;
  let name: string;

  const jobs = async (): Promise<JobRow[]> =>
    (
      await sql<JobRow>`
        select id, state, singleton_key, start_after from pgboss.job
        where name = ${name} order by created_on`.execute(t.db)
    ).rows;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterEach(async () => {
    await queue?.stop({ graceful: false });
  });
  afterAll(async () => t?.destroy());

  const start = () => {
    name = `test.keyed-${++n}`;
    queue = new PgBossJobQueue({
      databaseUrl: t.url,
      role: 'worker',
      poolSize: 4,
      queue: { pollingSeconds: 0.5, superviseSeconds: 60 },
      onError: () => {},
    });
    return queue;
  };

  it("a keyed send inside a transaction commits with the transaction's data, and a rollback takes it back", async () => {
    start();
    await t.db.transaction().execute(async (trx) => {
      expect(await queue.sendKeyed(name, { n: 1 }, { key: 'a', within: sqlRunner(trx) })).not.toBe(
        null,
      );
    });
    await t.db
      .transaction()
      .execute(async (trx) => {
        await queue.sendKeyed(name, { n: 2 }, { key: 'b', within: sqlRunner(trx) });
        throw new Error('roll back');
      })
      .catch(() => undefined);
    expect((await jobs()).map((j) => j.singleton_key)).toEqual(['a']);
  });

  it('the same key again while one waits is not queued twice: null, and the transaction carries on', async () => {
    start();
    await t.db.transaction().execute(async (trx) => {
      expect(await queue.sendKeyed(name, {}, { key: 'a', within: sqlRunner(trx) })).not.toBe(null);
      expect(await queue.sendKeyed(name, {}, { key: 'a', within: sqlRunner(trx) })).toBe(null);
      // The refused insert did not abort the transaction: this statement still runs.
      await sql`select 1`.execute(trx);
    });
    expect(await queue.sendKeyed(name, {}, { key: 'a' })).toBe(null);
    expect(await queue.sendKeyed(name, {}, { key: 'b' })).not.toBe(null);
    expect((await jobs()).map((j) => j.singleton_key)).toEqual(['a', 'b']);
  });

  it('while a job runs, one job with its key may wait, to run later (how a job puts itself off)', async () => {
    start();
    const hold = latch();
    const ran: string[] = [];
    await queue.work<{ n: number }>(
      name,
      async (job) => {
        ran.push(String(job.data.n));
        if (job.data.n === 1) await hold.wait;
      },
      { keyed: true },
    );
    await queue.sendKeyed(name, { n: 1 }, { key: 'a' });
    await waitFor(async () => (ran.length === 1 ? true : undefined));

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    expect(await queue.sendKeyed(name, { n: 2 }, { key: 'a', startAfter: tomorrow })).not.toBe(
      null,
    );
    // Only one may wait per key.
    expect(await queue.sendKeyed(name, { n: 3 }, { key: 'a' })).toBe(null);
    hold.open();

    const settled = await waitFor(async () => {
      const rows = await jobs();
      return rows[0]?.state === 'completed' ? rows : undefined;
    });
    expect(settled.map((j) => j.state)).toEqual(['completed', 'created']);
    expect(settled[1]!.start_after.getTime()).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    await new Promise((r) => setTimeout(r, 1500));
    expect(ran).toEqual(['1']);
  });

  it('a queue that asks for 2 at once runs two jobs side by side', async () => {
    start();
    const hold = latch();
    let running = 0;
    let most = 0;
    await queue.work(
      name,
      async () => {
        running++;
        most = Math.max(most, running);
        await hold.wait;
        running--;
      },
      { keyed: true, concurrency: 2 },
    );
    for (const key of ['a', 'b', 'c']) await queue.sendKeyed(name, {}, { key });
    await waitFor(async () => (running === 2 ? true : undefined));
    await new Promise((r) => setTimeout(r, 1500));
    expect(most).toBe(2);
    hold.open();
    await waitFor(async () =>
      (await jobs()).every((j) => j.state === 'completed') ? true : undefined,
    );
  });

  it('a keyed queue is refused as an unkeyed one, so no process quietly creates it without its key rule', async () => {
    start();
    await queue.sendKeyed(name, {}, { key: 'a' });
    await expect(queue.send(name, {})).rejects.toThrow(/keyed/);
  });
});
