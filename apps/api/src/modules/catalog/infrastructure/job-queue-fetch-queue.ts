import type { JobQueue } from '../../platform/application/job-queue.js';
import { FETCH_BOARD_QUEUE, type FetchBoardJob } from '../application/fetch-board.js';
import type { FetchQueue } from '../application/ports/fetch-queue.js';

/** Fetch jobs on the shared pg-boss queue (ADR 003). */
export class JobQueueFetchQueue implements FetchQueue {
  constructor(private readonly queue: JobQueue) {}

  async enqueueFetch(boardId: string, options: { aiBackfillSince?: Date } = {}): Promise<void> {
    const since = options.aiBackfillSince?.toISOString();
    await this.queue.send<FetchBoardJob>(
      FETCH_BOARD_QUEUE,
      since ? { boardId, aiBackfillSince: since } : { boardId },
    );
  }
}
