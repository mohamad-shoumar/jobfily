import type { Clock } from '../../../shared/clock.js';
import type { JobQueue } from './job-queue.js';

export const PING_QUEUE = 'ping';

export interface PingAnswer {
  jobId: string;
  answeredAt: Date;
}

/** Port: where the worker's answers to pings are kept. */
export interface PingAnswers {
  /**
   * Records the answer to one job. Only the newest answer is kept, so the store stays one answer
   * however many pings there are. Recording the same job again changes nothing.
   */
  record(answer: PingAnswer): Promise<void>;
  /** The most recent answer, or null when no ping was ever answered. */
  latest(): Promise<PingAnswer | null>;
}

/** Use case behind POST /queue/ping: the api only queues; it never answers itself. */
export class SendPing {
  constructor(private readonly queue: JobQueue) {}

  async execute(): Promise<{ jobId: string }> {
    return { jobId: await this.queue.send(PING_QUEUE, {}) };
  }
}

/** Use case run by the worker for each ping job. Safe to run twice for one job. */
export class AnswerPing {
  constructor(
    private readonly answers: PingAnswers,
    private readonly clock: Clock,
  ) {}

  async execute(jobId: string): Promise<void> {
    await this.answers.record({ jobId, answeredAt: this.clock.now() });
  }
}
