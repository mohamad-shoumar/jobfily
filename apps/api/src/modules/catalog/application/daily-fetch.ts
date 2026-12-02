import type { BoardRepository } from './ports/catalog-store.js';
import type { FetchQueue } from './ports/fetch-queue.js';

export const DAILY_FETCH_QUEUE = 'catalog.daily-fetch';
/** Every day at 02:00 UTC. */
export const DAILY_FETCH_CRON = '0 2 * * *';

/**
 * The daily fetch: one queued fetch per active board, so a slow or broken board costs only its own
 * job. Running it twice queues the boards twice, which is safe: a fetch of an unchanged board
 * writes nothing but its last_fetched_at.
 */
export class EnqueueDailyFetch {
  constructor(
    private readonly boards: Pick<BoardRepository, 'activeIds'>,
    private readonly queue: FetchQueue,
  ) {}

  async execute(): Promise<{ queued: number }> {
    const ids = await this.boards.activeIds();
    for (const boardId of ids) await this.queue.enqueueFetch(boardId);
    return { queued: ids.length };
  }
}
