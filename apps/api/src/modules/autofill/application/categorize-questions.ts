import { UNKNOWN_CATEGORY } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import type { SpendLedger } from '../../catalog/application/ports/spend-ledger.js';
import { ModelUnavailableError } from '../../catalog/application/ports/tag-model.js';
import { utcDay } from '../../catalog/domain/tagger/stored-tags.js';
import type { QuestionCategoryStore } from './ports/question-categories.js';
import type { QuestionCategorizer } from './question-categorizer/categorizer.js';
import { BATCH_SIZE } from './question-categorizer/prompt.js';

/**
 * Reserved of the day's cap before each call, then settled at what the call cost. A batch of 25
 * cost about $0.002 with Claude Haiku (8 questions: $0.0011, mostly the cached instructions), so
 * this is a ceiling with room to spare.
 */
export const RESERVE_USD_PER_BATCH = 0.01;
/** This many failed batches in a row end the run: the next would fail too. */
const MAX_FAILURES_IN_A_ROW = 3;

export interface CategorizeQuestionsDeps {
  store: QuestionCategoryStore;
  categorizer: Pick<QuestionCategorizer, 'categorize' | 'version'>;
  /** The catalog's spend ledger: the same daily cap as the catalog tagger. */
  ledger: SpendLedger;
  clock: Clock;
  capUsd: number;
  batchSize?: number;
  log: (line: string) => void;
}

export interface CategorizeOptions {
  /** At most this many questions; null for all of them. */
  limit: number | null;
  /** Aborted to stop early: the batch being asked is finished and stored. */
  signal: AbortSignal;
}

export interface CategorizeReport {
  stop: 'done' | 'limit' | 'cap' | 'unavailable' | 'failing' | 'stopped';
  /** What went wrong, for 'unavailable' and 'failing'. */
  reason: string | null;
  categorised: number;
  confident: number;
  unknown: number;
  /** Batches whose call failed or whose reply did not read: a later run asks again. */
  failedBatches: number;
  spentUsd: number;
}

/**
 * Puts the stored questions that have no category yet in one, a batch per model call, in key order,
 * under the daily cap the catalog tagger keeps. What is categorised is kept in the table only, so a
 * run that is stopped, killed or out of budget loses nothing: the next one goes on where it was.
 */
export class CategorizeQuestions {
  constructor(private readonly deps: CategorizeQuestionsDeps) {}

  async plan(): Promise<{ toDo: number; estimateUsd: number }> {
    const toDo = await this.deps.store.countToCategorise();
    const batches = Math.ceil(toDo / this.batchSize());
    return { toDo, estimateUsd: (batches * RESERVE_USD_PER_BATCH) / 5 };
  }

  private batchSize = () => this.deps.batchSize ?? BATCH_SIZE;

  async run({ limit, signal }: CategorizeOptions): Promise<CategorizeReport> {
    const { store, categorizer, ledger, clock, capUsd, log } = this.deps;
    const report: CategorizeReport = {
      stop: 'done',
      reason: null,
      categorised: 0,
      confident: 0,
      unknown: 0,
      failedBatches: 0,
      spentUsd: 0,
    };
    const end = (stop: CategorizeReport['stop'], reason: string | null = null) =>
      Object.assign(report, { stop, reason });
    let after: string | null = null;
    let asked = 0;
    let failuresInRow = 0;
    for (;;) {
      if (signal.aborted) return end('stopped');
      const room = limit === null ? this.batchSize() : Math.min(this.batchSize(), limit - asked);
      if (room <= 0) return end('limit');
      const batch = await store.toCategorise(after, room);
      if (batch.length === 0) return end('done');
      after = batch.at(-1)!.key;
      const at = clock.now();
      const reservation = await ledger.reserve({
        day: utcDay(at),
        postingId: null,
        amountUsd: RESERVE_USD_PER_BATCH,
        capUsd,
        at,
      });
      if (reservation === null) return end('cap');
      let result;
      try {
        result = await categorizer.categorize(batch);
      } catch (error) {
        await ledger.release(reservation.id);
        if (error instanceof ModelUnavailableError) return end('unavailable', error.message);
        throw error;
      }
      asked += batch.length;
      const { usage } = result;
      if (usage === null) await ledger.release(reservation.id);
      else {
        // A call with no reported cost is charged its reservation, so the cap still holds.
        const costUsd = usage.costUsd ?? RESERVE_USD_PER_BATCH;
        report.spentUsd += costUsd;
        await ledger.settle(
          reservation.id,
          {
            costUsd,
            calls: 1,
            inputTokens: usage.inputTokens,
            cachedInputTokens: usage.cachedInputTokens,
            outputTokens: usage.outputTokens,
          },
          clock.now(),
        );
      }
      if (result.results === null) {
        report.failedBatches += 1;
        failuresInRow += 1;
        log(`a batch of ${batch.length} failed (${result.failure ?? 'unknown'}): left for later`);
        if (failuresInRow >= MAX_FAILURES_IN_A_ROW) return end('failing', result.failure);
        continue;
      }
      failuresInRow = 0;
      const rows = batch.map((q, i) => ({ key: q.key, ...result.results![i]! }));
      await store.save(rows, categorizer.version, clock.now());
      report.categorised += rows.length;
      report.confident += rows.filter((r) => r.confident).length;
      report.unknown += rows.filter((r) => r.category === UNKNOWN_CATEGORY).length;
      log(`${report.categorised} categorised, $${report.spentUsd.toFixed(4)}`);
    }
  }
}
