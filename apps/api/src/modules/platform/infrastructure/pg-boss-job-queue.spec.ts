import { describe, expect, it } from 'vitest';
import { pgBossOptions, workOptions } from './pg-boss-job-queue.js';

const base = { databaseUrl: 'postgres://u:p@localhost:5432/jobfily', poolSize: 2 };
const queue = { pollingSeconds: 30, superviseSeconds: 60 };

describe('pg-boss settings per process', () => {
  it('the api only sends: no cron timers, no maintenance, no instance heartbeat, so an idle api sends the database nothing', () => {
    const options = pgBossOptions({ ...base, role: 'api', queue });
    expect(options.schedule).toBe(false);
    expect(options.supervise).toBe(false);
    expect(options.registerInstance).toBe(false);
  });

  it('the api slows the two timers pg-boss always runs (queue-list refresh, background-migration check) to once an hour', () => {
    const options = pgBossOptions({ ...base, role: 'api', queue });
    expect(options.queueCacheIntervalSeconds).toBe(3600);
    expect(options.bamIntervalSeconds).toBe(3600);
  });

  it('the worker alone runs schedules and maintenance, at the configured maintenance interval', () => {
    const options = pgBossOptions({
      ...base,
      role: 'worker',
      queue: { ...queue, superviseSeconds: 7 },
    });
    expect(options.schedule).toBe(true);
    expect(options.supervise).toBe(true);
    expect(options.superviseIntervalSeconds).toBe(7);
    // A stuck job is only looked at when the queue's monitor is due: same interval, or a crash waits longer.
    expect(options.monitorIntervalSeconds).toBe(7);
  });

  it("the worker reads its queues' waiting counts at the maintenance interval, which draining needs", () => {
    const options = pgBossOptions({
      ...base,
      role: 'worker',
      queue: { ...queue, superviseSeconds: 7 },
    });
    expect(options.queueCacheIntervalSeconds).toBe(7);
  });

  it('the worker registers in pg-boss under the name "worker", which its container health check looks for', () => {
    const options = pgBossOptions({ ...base, role: 'worker', queue });
    expect(options.registerInstance).toBe(true);
    expect(options.instanceName).toBe('worker');
  });

  it('both processes may install or upgrade the pg-boss schema, so either can start first on a new database', () => {
    expect(pgBossOptions({ ...base, role: 'api', queue }).migrate).toBe(true);
    expect(pgBossOptions({ ...base, role: 'worker', queue }).migrate).toBe(true);
  });

  it('the worker polls for jobs at the configured interval, not every second', () => {
    expect(workOptions({ pollingSeconds: 30, superviseSeconds: 60 }).pollingIntervalSeconds).toBe(
      30,
    );
    expect(workOptions({ pollingSeconds: 1, superviseSeconds: 60 }).pollingIntervalSeconds).toBe(1);
  });
});

describe('how many jobs of one queue a worker runs at once', () => {
  it('one at a time unless a queue asks for more', () => {
    expect(workOptions({ pollingSeconds: 30, superviseSeconds: 60 }).localConcurrency).toBe(1);
  });

  it('a queue that asks for 3 gets 3 loops in this process, each taking one job at a time', () => {
    const options = workOptions({ pollingSeconds: 30, superviseSeconds: 60 }, 3);
    expect(options.localConcurrency).toBe(3);
    expect(options.batchSize).toBe(1);
  });
});

describe('a queue that drains its backlog', () => {
  it('takes its next job at once while more than one job waits, instead of after a polling interval', () => {
    const options = workOptions({ pollingSeconds: 30, superviseSeconds: 60 }, 1, true);
    expect(options.burstWhenReadyExceeds).toBe(1);
    expect(options.pollingIntervalSeconds).toBe(30);
    expect(options.batchSize).toBe(1);
  });

  it('a queue that does not ask to drain waits the polling interval after each job', () => {
    expect(workOptions({ pollingSeconds: 30, superviseSeconds: 60 })).not.toHaveProperty(
      'burstWhenReadyExceeds',
    );
    expect(workOptions({ pollingSeconds: 30, superviseSeconds: 60 }, 2, false)).not.toHaveProperty(
      'burstWhenReadyExceeds',
    );
  });
});
