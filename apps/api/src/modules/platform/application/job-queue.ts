/** A queued job as a handler sees it. */
export interface QueuedJob<Data> {
  id: string;
  data: Data;
}

/** Runs SQL on the caller's transaction, so a job sent through it commits with the caller's writes. */
export interface SqlTransaction {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface KeyedSendOptions {
  /** At most one job per key waits, and one per key runs (a running job may queue its own next run). */
  key: string;
  /** The job is not run before this time. */
  startAfter?: Date;
  /** Inserts the job on this transaction (ADR 003: a data change and its job commit together). */
  within?: SqlTransaction;
}

export interface WorkOptions {
  /** The queue's jobs carry a key (sendKeyed). Every process must say the same for one queue. */
  keyed?: boolean;
  /** How many of the queue's jobs this process runs at once. 1 unless set. */
  concurrency?: number;
  /**
   * While more than one job waits, take the next one as soon as a job ends, instead of waiting a
   * polling interval after each job. For queues that get a big batch at once (the daily fetch).
   */
  drain?: boolean;
}

/**
 * Port: the queue between the api and the worker (ADR 003).
 * Delivery is at least once: a job whose worker dies mid-run is run again,
 * so every handler must be safe to repeat (keyed by job id).
 */
export interface JobQueue {
  /** Queues a job and returns its id. */
  send<Data extends object>(queue: string, data: Data): Promise<string>;
  /**
   * Queues a job on a keyed queue. Returns null, and changes nothing, when a job with the same key
   * is already waiting; a refused send inside `within` leaves that transaction usable.
   */
  sendKeyed<Data extends object>(
    queue: string,
    data: Data,
    options: KeyedSendOptions,
  ): Promise<string | null>;
  /** Runs `handler` for each job of `queue`. A handler that throws sends the job back for a retry. */
  work<Data extends object>(
    queue: string,
    handler: (job: QueuedJob<Data>) => Promise<void>,
    options?: WorkOptions,
  ): Promise<void>;
  /** Sends an empty job to `queue` on a cron schedule (UTC). Scheduling it again replaces it. */
  schedule(queue: string, cron: string): Promise<void>;
}
