import type { Database } from '../../../database/database.js';
import { sqlRunner } from '../../../database/sql-runner.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import {
  AI_TAG_QUEUE,
  type AiTagJob,
  type AiTagQueue,
  aiTagKey,
} from '../application/ports/ai-tag-queue.js';

/**
 * AI-tag jobs on the shared pg-boss queue (ADR 003), keyed by posting and content hash. Given a
 * transaction, each job is inserted on it, so it commits or rolls back with the fetch's writes.
 */
export class JobQueueAiTagQueue implements AiTagQueue {
  constructor(
    private readonly queue: JobQueue,
    private readonly db: Database,
  ) {}

  async enqueue(jobs: AiTagJob[]): Promise<number> {
    const within = sqlRunner(this.db);
    let queued = 0;
    for (const job of jobs) {
      const id = await this.queue.sendKeyed(AI_TAG_QUEUE, job, { key: aiTagKey(job), within });
      if (id !== null) queued++;
    }
    return queued;
  }

  async defer(job: AiTagJob, until: Date): Promise<void> {
    // Null when a job with this key already waits: that one runs instead, so nothing is lost.
    await this.queue.sendKeyed(AI_TAG_QUEUE, job, { key: aiTagKey(job), startAfter: until });
  }
}
