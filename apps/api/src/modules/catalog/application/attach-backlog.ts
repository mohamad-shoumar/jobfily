import type { PostingRepository } from './ports/catalog-store.js';
import type { FetchQueue } from './ports/fetch-queue.js';

export interface AttachBacklogDeps {
  postings: Pick<PostingRepository, 'awaitingAttach'>;
  fetchQueue: FetchQueue;
}

export interface AttachBacklogPlan {
  /** Boards with open developer postings that have no job. */
  boards: number;
  postings: number;
  /** Fetches queued (0 on a dry run). */
  queued: number;
}

/**
 * The attach catch-up: open developer postings saved without a job (before the attach step existed,
 * or while it could not run). The catalog keeps no posting text, and a job's key is made from the
 * title and place, so it queues a fetch of each board that has such postings: the fetch reads the
 * text again and attaches every listed developer posting with no job, in batches per board, through
 * the same transaction and rules as the daily fetch. Running it again once those fetches are done
 * finds nothing and queues nothing.
 */
export class EnqueueAttachBacklog {
  constructor(private readonly deps: AttachBacklogDeps) {}

  async execute(options: { dryRun: boolean }): Promise<AttachBacklogPlan> {
    const boards = await this.deps.postings.awaitingAttach();
    let queued = 0;
    if (!options.dryRun) {
      for (const board of boards) {
        await this.deps.fetchQueue.enqueueFetch(board.boardId);
        queued++;
      }
    }
    return {
      boards: boards.length,
      postings: boards.reduce((n, b) => n + b.postings, 0),
      queued,
    };
  }
}
