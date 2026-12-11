import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AiTagPosting, type AiTagOutcome } from '../application/ai-tag-posting.js';
import { AI_TAG_QUEUE, type AiTagJob } from '../application/ports/ai-tag-queue.js';
import { ModelUnavailableError } from '../application/ports/tag-model.js';
import type { CatalogConfig } from './catalog.config.js';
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
        `${result.closed} closed, ${result.unread.length} unread; ${result.attached} attached to jobs, ` +
        `jobs: ${result.jobsCreated} created, ${result.jobsReopened} reopened, ` +
        `${result.jobsUpdated} updated, ${result.jobsClosed} closed; ${result.aiQueued} queued for AI tags`
      );
  }
}

export const CATALOG_CONFIG = Symbol('CATALOG_CONFIG');

/** Counts logged as they pass these, so a day with many deferrals is a few lines. */
const MILESTONES = new Set([10, 100, 1_000, 10_000, 100_000]);

/**
 * The AI tagger's log: day totals worth seeing (the cap reached, how many postings it put off) and
 * failed model calls, never a line per posting tagged as planned.
 */
export class AiTagLog {
  private day: string | null = null;
  private deferred = 0;

  private saidUnavailable = false;

  constructor(private readonly capUsd: number) {}

  /** The model can't be reached at all: said once, until a posting is read again. */
  unavailable(reason: string): string[] {
    if (this.saidUnavailable) return [];
    this.saidUnavailable = true;
    return [
      `AI tagging: ${reason}; postings keep their code tags, and \`pnpm ai-backfill\` reads them later`,
    ];
  }

  lines(outcome: AiTagOutcome): string[] {
    if (outcome.outcome === 'tagged') {
      this.saidUnavailable = false;
      return outcome.fallback === 'model_error'
        ? [
            `AI tagging: a model call failed (${outcome.fallbackDetail}); ` +
              'the posting keeps its code tags',
          ]
        : [];
    }
    if (outcome.outcome !== 'deferred') return [];
    const { day } = outcome;
    if (day.day !== this.day) {
      this.day = day.day;
      this.deferred = 1;
      return [
        `AI tagging: daily cap reached on ${day.day} ($${day.spentUsd.toFixed(4)} of ` +
          `$${this.capUsd.toFixed(4)}, ${day.postings} postings read); deferred postings run ` +
          `again from ${outcome.until.toISOString()}`,
      ];
    }
    this.deferred++;
    return MILESTONES.has(this.deferred)
      ? [`AI tagging: ${this.deferred} postings deferred by the cap on ${day.day}`]
      : [];
  }
}

/**
 * Queue handlers: the daily fetch queues one fetch per active board; each fetch runs on its own and
 * queues an AI-tag job per new or changed posting, which runs here when the AI tagger is on.
 */
@Injectable()
export class CatalogWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('CatalogFetch');
  private readonly aiLogger = new Logger('CatalogAiTag');

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(FetchBoard) private readonly fetchBoard: FetchBoard,
    @Inject(EnqueueDailyFetch) private readonly enqueueDailyFetch: EnqueueDailyFetch,
    @Inject(AiTagPosting) private readonly aiTagPosting: AiTagPosting | null,
    @Inject(CATALOG_CONFIG) private readonly config: CatalogConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work<FetchBoardJob>(
      FETCH_BOARD_QUEUE,
      async (job) => {
        const since = job.data.aiBackfillSince;
        const result = await this.fetchBoard.execute(
          job.data.boardId,
          since ? { aiBackfillSince: new Date(since) } : {},
        );
        // A failed fetch is an answer, not a crash: the job completes, the board keeps its old
        // last_fetched_at, and tomorrow's fetch tries again.
        if (result.outcome === 'fetched') this.logger.log(describeFetch(result));
        else this.logger.warn(describeFetch(result));
        // The daily fetch queues every active board at once: without draining, one board every polling
        // interval (30 s) would be 2,880 boards a day.
      },
      { drain: true },
    );
    await this.queue.work(DAILY_FETCH_QUEUE, async () => {
      const { queued } = await this.enqueueDailyFetch.execute();
      this.logger.log(`daily fetch: ${queued} boards queued`);
    });
    await this.queue.schedule(DAILY_FETCH_QUEUE, DAILY_FETCH_CRON);
    await this.workAiTags();
  }

  /** The AI-tag handler, only when the tagger is on; with it off no process even creates the queue. */
  private async workAiTags(): Promise<void> {
    const { ai } = this.config;
    const use = this.aiTagPosting;
    if (ai.tagger === 'off' || use === null) return;
    const log = new AiTagLog(ai.dailyUsd);
    await this.queue.work<AiTagJob>(
      AI_TAG_QUEUE,
      async (job) => {
        try {
          for (const line of log.lines(await use.execute(job.data))) this.aiLogger.warn(line);
        } catch (error) {
          if (error instanceof ModelUnavailableError) {
            for (const line of log.unavailable(error.message)) this.aiLogger.warn(line);
          }
          throw error; // back to the queue, which tries the job twice more
        }
      },
      { keyed: true, concurrency: ai.concurrency },
    );
  }
}
