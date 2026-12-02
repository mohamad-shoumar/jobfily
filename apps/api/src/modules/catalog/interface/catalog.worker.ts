import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import {
  DAILY_FETCH_CRON,
  DAILY_FETCH_QUEUE,
  EnqueueDailyFetch,
} from '../application/daily-fetch.js';
import {
  FETCH_BOARD_QUEUE,
  FetchBoard,
  type FetchBoardJob,
  type FetchBoardResult,
} from '../application/fetch-board.js';

/** One log line per board fetch, with its time, for the performance report. */
export function describeFetch(result: FetchBoardResult): string {
  switch (result.outcome) {
    case 'no_board':
      return `board ${result.boardId}: no such board, nothing fetched`;
    case 'failed':
      return `board ${result.boardId} ${result.board}: fetch failed in ${result.ms} ms, nothing closed: ${result.reason}`;
    case 'fetched':
      return (
        `board ${result.boardId} ${result.board}: fetched in ${result.ms} ms, ${result.listed} listed, ` +
        `${result.added} added, ${result.changed} changed, ${result.unchanged} unchanged, ` +
        `${result.closed} closed, ${result.jobsClosed} jobs closed, ${result.unread.length} unread, ` +
        `${result.awaitingAttach} awaiting attach`
      );
  }
}

/** Queue handlers: the daily fetch queues one fetch per active board; each fetch runs on its own. */
@Injectable()
export class CatalogWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('CatalogFetch');

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(FetchBoard) private readonly fetchBoard: FetchBoard,
    @Inject(EnqueueDailyFetch) private readonly enqueueDailyFetch: EnqueueDailyFetch,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work<FetchBoardJob>(FETCH_BOARD_QUEUE, async (job) => {
      const result = await this.fetchBoard.execute(job.data.boardId);
      // A failed fetch is an answer, not a crash: the job completes, the board keeps its old
      // last_fetched_at, and tomorrow's fetch tries again.
      if (result.outcome === 'fetched') this.logger.log(describeFetch(result));
      else this.logger.warn(describeFetch(result));
    });
    await this.queue.work(DAILY_FETCH_QUEUE, async () => {
      const { queued } = await this.enqueueDailyFetch.execute();
      this.logger.log(`daily fetch: ${queued} boards queued`);
    });
    await this.queue.schedule(DAILY_FETCH_QUEUE, DAILY_FETCH_CRON);
  }
}
