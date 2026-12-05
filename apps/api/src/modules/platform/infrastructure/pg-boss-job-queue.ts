import {
  PgBoss,
  type ConstructorOptions,
  type QueuePolicy,
  type WorkOptions as PgBossWorkOptions,
} from 'pg-boss';
import type {
  JobQueue,
  KeyedSendOptions,
  QueuedJob,
  WorkOptions,
} from '../application/job-queue.js';
import { WORKER_INSTANCE_NAME } from '../application/worker-health.js';

/** Finished jobs are deleted by pg-boss maintenance one day after they finish (data rule 1). */
export const KEEP_FINISHED_SECONDS = 24 * 60 * 60;

const HOUR = 60 * 60;

/**
 * What every queue's jobs carry, the same in api and worker (a job copies them from its queue when
 * it is sent, and the api sends):
 * - `heartbeatSeconds` 30: a running job's worker marks it alive every 15 s; one silent for 30 s
 *   is handed back at the next maintenance pass. So a crashed worker's job runs again within about
 *   30 s + one maintenance interval + one poll, instead of after the 15 minute expiry. Not lower:
 *   a handler that blocks the event loop (a slow regex on a hostile posting) stops the heartbeat
 *   too, and 30 s leaves room over the worst measured (8 s) before a live job looks dead.
 * - `expireInSeconds` 900: the cap on one run, for a handler that hangs while its process lives
 *   (the heartbeat keeps beating). pg-boss's default, now chosen: a board fetch takes seconds, and
 *   the slowest real one is not measured yet.
 * - `retryLimit` 2: three tries in all. Handlers are safe to repeat; a job that fails three times
 *   is a bug or a board that is down, and tomorrow's schedule fetches the board again anyway.
 */
export const JOB_SETTINGS = {
  heartbeatSeconds: 30,
  expireInSeconds: 15 * 60,
  retryLimit: 2,
  deleteAfterSeconds: KEEP_FINISHED_SECONDS,
} as const;

/** How the worker's queue loops run. The same numbers decide how soon a crashed job is run again. */
export interface QueueTiming {
  /** How often an idle worker asks the database for a job. Every ask wakes the database. */
  pollingSeconds: number;
  /** How often the worker's maintenance pass runs: it hands back jobs whose worker died, and deletes old ones. */
  superviseSeconds: number;
}

export interface PgBossJobQueueOptions {
  databaseUrl: string;
  /** The worker runs handlers, schedules and maintenance; the api only sends. */
  role: 'api' | 'worker';
  /** Connections pg-boss may open. Kept small: api and worker share one Neon compute. */
  poolSize: number;
  queue: QueueTiming;
  onError: (error: Error) => void;
}

/**
 * pg-boss's settings for one process. Every timer pg-boss runs is a query that keeps Neon awake,
 * so the api, which only sends, runs none it can avoid: cron schedules (`schedule`), maintenance
 * (`supervise`) and the instance heartbeat (`registerInstance`) run in the worker only. Two timers
 * pg-boss always runs (its queue-list refresh, and with `migrate` its background-migration check)
 * run hourly in the api: a queue it has not cached is read when first used, and the worker runs
 * the background migrations every minute.
 * `migrate` stays on in both: the pgboss schema is not in our SQL migrations, so whichever process
 * reaches a new database first installs or upgrades it (pg-boss takes a lock for that). With it off,
 * an api that starts first on a new database could not send until the worker had run.
 */
export function pgBossOptions(options: Omit<PgBossJobQueueOptions, 'onError'>): ConstructorOptions {
  const worker = options.role === 'worker';
  return {
    connectionString: options.databaseUrl,
    max: options.poolSize,
    migrate: true,
    schedule: worker,
    supervise: worker,
    registerInstance: worker,
    // The worker container's health check looks for this name (application/worker-health.ts).
    ...(worker ? { instanceName: WORKER_INSTANCE_NAME } : {}),
    // The worker refreshes its queues' waiting counts with maintenance: draining (workOptions) reads them.
    ...(worker
      ? { queueCacheIntervalSeconds: options.queue.superviseSeconds }
      : { queueCacheIntervalSeconds: HOUR, bamIntervalSeconds: HOUR }),
    // A dead worker's job is only handed back when its queue's monitor is due, so both run together.
    superviseIntervalSeconds: options.queue.superviseSeconds,
    monitorIntervalSeconds: options.queue.superviseSeconds,
  };
}

/**
 * How a worker waits for jobs: each loop takes one job at a time; `concurrency` loops run side by
 * side in this process. After each job a loop waits `pollingSeconds` before it asks again (pg-boss
 * polls on a fixed beat), so one loop runs at most one short job per polling interval: 2,880 a day at
 * 30 s. A draining queue skips that wait while more than one job waits (pg-boss's burst mode, judged on
 * the waiting count the worker reads every maintenance interval), and polls again once it is empty.
 */
export function workOptions(
  timing: QueueTiming,
  concurrency = 1,
  drain = false,
): PgBossWorkOptions {
  return {
    batchSize: 1,
    pollingIntervalSeconds: timing.pollingSeconds,
    localConcurrency: concurrency,
    ...(drain ? { burstWhenReadyExceeds: 1 } : {}),
  };
}

/**
 * A keyed queue is pg-boss's `stately` policy: per key, one job may wait and one may run. So a key
 * already waiting is not queued twice, while a running job can still queue its own next run.
 */
const KEYED: QueuePolicy = 'stately';
const UNKEYED: QueuePolicy = 'standard';

/**
 * The queue as pg-boss tables in our own Postgres (ADR 003), schema `pgboss`, created by pg-boss itself.
 * pg-boss is started on first use, so an api whose database is down still starts and answers /health.
 */
export class PgBossJobQueue implements JobQueue {
  private readonly boss: PgBoss;
  private starting: Promise<void> | undefined;
  /** Queues made ready in this process, by name. Each context's queues are made on first use. */
  private readonly ready = new Map<string, Promise<void>>();
  private stopped = false;

  constructor(private readonly options: PgBossJobQueueOptions) {
    this.boss = new PgBoss(pgBossOptions(options));
    this.boss.on('error', options.onError);
  }

  async send<Data extends object>(queue: string, data: Data): Promise<string> {
    this.assertRunning();
    await this.ensureQueue(queue, UNKEYED);
    const id = await this.boss.send(queue, data);
    if (!id) throw new Error(`queue ${queue} refused the job`);
    return id;
  }

  async sendKeyed<Data extends object>(
    queue: string,
    data: Data,
    options: KeyedSendOptions,
  ): Promise<string | null> {
    this.assertRunning();
    await this.ensureQueue(queue, KEYED);
    // pg-boss inserts with ON CONFLICT DO NOTHING: a key already waiting gives null, no error, so
    // the caller's transaction is not aborted.
    return this.boss.send(queue, data, {
      singletonKey: options.key,
      ...(options.startAfter ? { startAfter: options.startAfter } : {}),
      ...(options.within ? { db: options.within } : {}),
    });
  }

  async work<Data extends object>(
    queue: string,
    handler: (job: QueuedJob<Data>) => Promise<void>,
    options: WorkOptions = {},
  ): Promise<void> {
    await this.ensureQueue(queue, options.keyed ? KEYED : UNKEYED);
    await this.boss.work<Data>(
      queue,
      workOptions(this.options.queue, options.concurrency, options.drain),
      async ([job]) => {
        if (job) await handler({ id: job.id, data: job.data });
      },
    );
  }

  async schedule(queue: string, cron: string): Promise<void> {
    await this.ensureQueue(queue, UNKEYED);
    await this.boss.schedule(queue, cron, {}, { tz: 'UTC' });
  }

  /** One maintenance pass now: expires stuck jobs and deletes finished ones past their keep time. */
  async supervise(): Promise<void> {
    await this.start();
    await this.boss.supervise();
  }

  /**
   * Stops taking jobs and closes pg-boss's connections. `graceful: false` stops at once, the way a
   * crash would, and hands the jobs in progress back to the queue for a retry.
   */
  async stop(options: { graceful?: boolean } = {}): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (!this.starting) return;
    try {
      await this.starting;
    } catch {
      return; // never started, nothing to stop
    }
    await this.boss.stop({ graceful: options.graceful ?? true, close: true });
  }

  /** A queue made ready before stop() would otherwise reach the closed pg-boss with a vaguer error. */
  private assertRunning(): void {
    if (this.stopped) throw new Error('the job queue is stopped');
  }

  private start(): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('the job queue is stopped'));
    this.starting ??= this.boot().catch((error: unknown) => {
      this.starting = undefined; // try again on the next call
      throw error;
    });
    return this.starting;
  }

  private async boot(): Promise<void> {
    await this.boss.start();
  }

  /**
   * Creates `name` the first time this process uses it, so the shared queue never has to know
   * another context's queue names: sending to, working on or scheduling a queue declares it.
   */
  private ensureQueue(name: string, policy: QueuePolicy): Promise<void> {
    let ready = this.ready.get(name);
    if (!ready) {
      ready = this.makeReady(name, policy).catch((error: unknown) => {
        this.ready.delete(name); // try again on the next call
        throw error;
      });
      this.ready.set(name, ready);
    }
    return ready.then(() => this.assertPolicy(name, policy));
  }

  private readonly policies = new Map<string, QueuePolicy>();

  private async makeReady(name: string, policy: QueuePolicy): Promise<void> {
    await this.start();
    // create does nothing when the queue exists (api and worker both use it), so update too:
    // a queue made by an older build gets today's settings. The policy is set only at creation.
    await this.boss.createQueue(name, { ...JOB_SETTINGS, policy });
    await this.boss.updateQueue(name, JOB_SETTINGS);
    const stored = (await this.boss.getQueue(name))?.policy ?? UNKEYED;
    this.policies.set(name, stored);
  }

  /** A queue keeps the policy it was created with; using it the other way is a bug, said loudly. */
  private assertPolicy(name: string, wanted: QueuePolicy): void {
    const stored = this.policies.get(name);
    if (stored !== wanted) {
      const how = (p: QueuePolicy | undefined) => (p === KEYED ? 'keyed' : 'not keyed');
      throw new Error(`queue ${name} is ${how(stored)}, but was used as ${how(wanted)}`);
    }
  }
}
