import type { PostingRepository } from './ports/catalog-store.js';
import type { FetchQueue } from './ports/fetch-queue.js';

export interface AttachBacklogDeps {
  postings: Pick<PostingRepository, 'awaitingAttach'>;
  fetchQueue: FetchQueue;
}

export interface AttachBacklogPlan {
  /** Boards with such postings. */
  boards: number;
  /** Open developer postings that have no job. */
  postings: number;
  /**
   * Open developer postings on a job but with no print: given before the pair rule, or cleared by a
   * migration that changed what a print holds (0011). Not judged by the current rule.
   */
  unjudged: number;
  /** Fetches queued (0 on a dry run). */
  queued: number;
}

/**
 * The attach catch-up: open developer postings saved without a job (before the attach step existed,
 * or while it could not run), and those with no print: attached before the pair rule (migration
 * 0006), or whose print a later migration cleared (0011), which must be judged again (ADR 013).
 * The catalog keeps no posting text, and a print is made from the title, place and description,
 * so it queues a fetch of each board that has such postings: the fetch reads the text again and attaches every listed developer posting with no job
 * or no print, in batches per board, through the same transaction and rules as the daily fetch.
 * Running it again once those fetches are done finds nothing and queues nothing, and a fetch of
 * postings already judged changes nothing.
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
      unjudged: boards.reduce((n, b) => n + b.unjudged, 0),
      queued,
    };
  }
}
