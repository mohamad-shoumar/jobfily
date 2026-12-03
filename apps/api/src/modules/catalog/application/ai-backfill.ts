import type { Clock } from '../../../shared/clock.js';
import type { PostingRepository } from './ports/catalog-store.js';
import type { FetchQueue } from './ports/fetch-queue.js';

/**
 * Measured cost per 1,000 postings at API list price, prompt v4 on the 398 tune postings
 * (evals/tagger/README.md): a full read, and a title check alone. A non-developer posting whose title
 * check leads on to a full read costs more, so the estimate is a floor for those.
 */
export const FULL_READ_USD_PER_1000 = 1.12;
export const TITLE_CHECK_USD_PER_1000 = 0.23;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AiBackfillDeps {
  postings: Pick<PostingRepository, 'awaitingAiRead'>;
  fetchQueue: FetchQueue;
  clock: Clock;
  /** The AI tagger's version: postings it already read at their current content are left out. */
  aiVersion: string;
}

export interface AiBackfillPlan {
  since: Date;
  boards: number;
  developer: number;
  notDeveloper: number;
  /** From the measured cost per 1,000: developer postings get a full read, the rest a title check. */
  estimateUsd: number;
  /** Backfill fetches queued (0 on a dry run). */
  queued: number;
}

/**
 * The AI backfill: open postings first seen in the last `days` days that the model has not read.
 * The catalog keeps no posting text, so the backfill queues a fetch of each board that has such
 * postings (the board with the newest one first); that fetch reads the text and queues the AI-tag
 * jobs through the same queue and the same daily cap as the daily fetch.
 */
export class EnqueueAiBackfill {
  constructor(private readonly deps: AiBackfillDeps) {}

  async execute(options: { days: number; dryRun: boolean }): Promise<AiBackfillPlan> {
    const { postings, fetchQueue, clock, aiVersion } = this.deps;
    const since = new Date(clock.now().getTime() - options.days * DAY_MS);
    const boards = await postings.awaitingAiRead(since, aiVersion);
    const developer = boards.reduce((n, b) => n + b.developer, 0);
    const notDeveloper = boards.reduce((n, b) => n + b.notDeveloper, 0);
    let queued = 0;
    if (!options.dryRun) {
      for (const board of boards) {
        await fetchQueue.enqueueFetch(board.boardId, { aiBackfillSince: since });
        queued++;
      }
    }
    return {
      since,
      boards: boards.length,
      developer,
      notDeveloper,
      estimateUsd:
        (developer * FULL_READ_USD_PER_1000 + notDeveloper * TITLE_CHECK_USD_PER_1000) / 1000,
      queued,
    };
  }
}
