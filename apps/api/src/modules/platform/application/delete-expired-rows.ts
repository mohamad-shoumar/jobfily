import type { Clock } from '../../../shared/clock.js';
import {
  cutoffOf,
  EXPIRED_ROW_SWEEPS,
  type SweepName,
  sweptTables,
} from '../domain/expired-rows.js';

export const EXPIRED_ROWS_QUEUE = 'platform.expired-rows';
/** Every day at 04:30 UTC, after the daily fetch has been queued and before the title weights. */
export const EXPIRED_ROWS_CRON = '30 4 * * *';

/** Port: deletes expired rows of one sweep, a batch at a time. */
export interface ExpiredRows {
  /** Deletes at most `limit` rows (for mcp_tokens: connections) of the sweep older than `cutoff`. */
  deleteBatch(sweep: SweepName, cutoff: Date, limit: number): Promise<number>;
}

/**
 * The daily clean-up: rows past their expiry plus a margin, every table in turn, in small batches,
 * each its own statement, so no lock is held for long. Returns how many rows went, per table.
 */
export class DeleteExpiredRows {
  constructor(
    private readonly rows: ExpiredRows,
    private readonly clock: Clock,
    private readonly options: { batchSize: number } = { batchSize: 1000 },
  ) {}

  async execute(): Promise<Record<string, number>> {
    const now = this.clock.now();
    const counts: Record<string, number> = Object.fromEntries(sweptTables().map((t) => [t, 0]));
    for (const { sweep, table, marginMs } of EXPIRED_ROW_SWEEPS) {
      const cutoff = cutoffOf(now, marginMs);
      for (;;) {
        const deleted = await this.rows.deleteBatch(sweep, cutoff, this.options.batchSize);
        counts[table]! += deleted;
        if (deleted < this.options.batchSize) break;
      }
    }
    return counts;
  }
}
