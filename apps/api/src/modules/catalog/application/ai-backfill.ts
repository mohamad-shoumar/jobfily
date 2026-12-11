import type { Clock } from '../../../shared/clock.js';
import type { AiTagOutcome, AiTagPosting } from './ai-tag-posting.js';
import type { FetchBoard } from './fetch-board.js';
import type { AiTagJob, AiTagQueue } from './ports/ai-tag-queue.js';
import type { PostingRepository } from './ports/catalog-store.js';
import { ModelUnavailableError } from './ports/tag-model.js';

/**
 * Measured cost per 1,000 postings at API list price, prompt v4 (evals/tagger/README.md): a full
 * read, and a title check alone. A non-developer posting whose title check leads on to a full read
 * costs more, so the estimate is a floor for those.
 */
export const FULL_READ_USD_PER_1000 = 0.95;
export const TITLE_CHECK_USD_PER_1000 = 0.16;

/** This many failed calls in a row end the run: each is charged its reservation, and the next would fail too. */
const MAX_FAILURES_IN_A_ROW = 5;
/** A progress line after this many postings. */
const PROGRESS_EVERY = 25;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The AI-tag queue of a backfill: the jobs a board's fetch queues are held in this process until the
 * backfill takes them. Nothing reaches pg-boss, where a worker with the AI tagger off would never
 * run them and the text of every waiting posting would be stored.
 */
export class HeldAiTagJobs implements AiTagQueue {
  private held: AiTagJob[] = [];

  async enqueue(jobs: AiTagJob[]): Promise<number> {
    this.held.push(...jobs);
    return jobs.length;
  }

  /** Over the cap the run stops; the posting is still unread, so the next run finds it. */
  async defer(): Promise<void> {}

  take(): AiTagJob[] {
    const jobs = this.held;
    this.held = [];
    return jobs;
  }
}

export interface AiBackfillDeps {
  postings: Pick<PostingRepository, 'awaitingAiRead'>;
  /** Its AI-tag queue is `held`. */
  fetchBoard: Pick<FetchBoard, 'execute'>;
  held: HeldAiTagJobs;
  tagPosting: Pick<AiTagPosting, 'execute'>;
  clock: Clock;
  /** The AI tagger's version: postings it already read at their current content are left out. */
  aiVersion: string;
  log: (line: string) => void;
}

export interface AiBackfillPlan {
  since: Date;
  /** Boards with such postings, the one with the newest first. */
  boardIds: string[];
  developer: number;
  notDeveloper: number;
  /** From the measured cost per 1,000: developer postings get a full read, the rest a title check. */
  estimateUsd: number;
}

export interface AiBackfillOptions {
  /** At most this many postings; null for all of them. */
  limit: number | null;
  /** Postings read at once. */
  concurrency: number;
  /** Aborted to stop early: postings being read are finished and stored. */
  signal: AbortSignal;
}

export interface AiBackfillReport {
  /**
   * Why it ended: every planned posting was read, the limit, the daily cap, the model can't be
   * reached, calls kept failing, or it was asked to stop.
   */
  stop: 'done' | 'limit' | 'cap' | 'unavailable' | 'failing' | 'stopped';
  /** What went wrong, for 'unavailable' and 'failing'. */
  reason: string | null;
  read: number;
  /** Failed calls: those postings keep their code tags, and a later run asks again. */
  failed: number;
  /** Postings that became a developer posting, or stopped being one. */
  verdictsChanged: number;
  spentUsd: number;
  boardsFailed: number;
}

/**
 * The AI backfill: reads open postings first seen in the last `days` days that the model has not
 * read, in this process. The catalog keeps no posting text, so each board that has such postings is
 * fetched again (an ordinary fetch, which also stores what changed), and its unread postings go
 * straight to the same AiTagPosting the worker runs, under the same daily cap.
 *
 * What is read is kept in the database only (posting_tags), so a run that is stopped, killed or out
 * of budget loses nothing: the next one plans what is still unread.
 */
export class AiBackfill {
  constructor(private readonly deps: AiBackfillDeps) {}

  async plan(days: number): Promise<AiBackfillPlan> {
    const { postings, clock, aiVersion } = this.deps;
    const since = new Date(clock.now().getTime() - days * DAY_MS);
    const boards = await postings.awaitingAiRead(since, aiVersion);
    const developer = boards.reduce((n, b) => n + b.developer, 0);
    const notDeveloper = boards.reduce((n, b) => n + b.notDeveloper, 0);
    return {
      since,
      boardIds: boards.map((b) => b.boardId),
      developer,
      notDeveloper,
      estimateUsd:
        (developer * FULL_READ_USD_PER_1000 + notDeveloper * TITLE_CHECK_USD_PER_1000) / 1000,
    };
  }

  async run(plan: AiBackfillPlan, options: AiBackfillOptions): Promise<AiBackfillReport> {
    const { tagPosting, log } = this.deps;
    const report: AiBackfillReport = {
      stop: 'done',
      reason: null,
      read: 0,
      failed: 0,
      verdictsChanged: 0,
      spentUsd: 0,
      boardsFailed: 0,
    };
    const jobs = this.unread(plan, report);
    let ended = false;
    const end = (stop: AiBackfillReport['stop'], reason: string | null = null) => {
      if (ended) return;
      ended = true;
      Object.assign(report, { stop, reason });
    };
    let started = 0;
    let failedInARow = 0;

    const count = (outcome: AiTagOutcome) => {
      if (outcome.outcome === 'deferred') end('cap');
      if (outcome.outcome !== 'tagged') return;
      report.spentUsd += outcome.costUsd;
      if (outcome.verdictChanged) report.verdictsChanged++;
      if (outcome.fallback === 'model_error') {
        report.failed++;
        if (++failedInARow >= MAX_FAILURES_IN_A_ROW) end('failing', outcome.fallbackDetail);
        return;
      }
      failedInARow = 0;
      if (++report.read % PROGRESS_EVERY === 0) {
        log(`${report.read} postings read, $${report.spentUsd.toFixed(4)}`);
      }
    };

    const loop = async () => {
      while (!ended) {
        if (options.signal.aborted) return end('stopped');
        if (options.limit !== null && started >= options.limit) return end('limit');
        started++;
        try {
          const next = await jobs.next(); // the loops share one iterator, so each gets its own job
          if (next.done) return;
          count(await tagPosting.execute(next.value));
        } catch (error) {
          if (!(error instanceof ModelUnavailableError)) {
            ended = true; // the other loops finish the posting they are reading
            throw error;
          }
          end('unavailable', error.message);
        }
      }
    };
    const loops = await Promise.allSettled(Array.from({ length: options.concurrency }, loop));
    const broken = loops.find((l) => l.status === 'rejected');
    if (broken) throw broken.reason;
    return report;
  }

  private async *unread(
    plan: AiBackfillPlan,
    report: AiBackfillReport,
  ): AsyncGenerator<AiTagJob, void> {
    const { fetchBoard, held, log } = this.deps;
    for (const boardId of plan.boardIds) {
      const result = await fetchBoard.execute(boardId, { aiBackfillSince: plan.since });
      if (result.outcome === 'failed') {
        report.boardsFailed++;
        log(`board ${result.board}: fetch failed, its postings wait: ${result.reason}`);
      }
      yield* held.take();
    }
  }
}
