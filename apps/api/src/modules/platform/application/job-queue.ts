/** A queued job as a handler sees it. */
export interface QueuedJob<Data> {
  id: string;
  data: Data;
}

/**
 * Port: the queue between the api and the worker (ADR 003).
 * Delivery is at least once: a job whose worker dies mid-run is run again,
 * so every handler must be safe to repeat (keyed by job id).
 */
export interface JobQueue {
  /** Queues a job and returns its id. */
  send<Data extends object>(queue: string, data: Data): Promise<string>;
  /** Runs `handler` for each job of `queue`. A handler that throws sends the job back for a retry. */
  work<Data extends object>(
    queue: string,
    handler: (job: QueuedJob<Data>) => Promise<void>,
  ): Promise<void>;
  /** Sends an empty job to `queue` on a cron schedule (UTC). Scheduling it again replaces it. */
  schedule(queue: string, cron: string): Promise<void>;
}
