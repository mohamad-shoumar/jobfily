import type { AiBackfillReport } from '../application/ai-backfill.js';

/** Why a backfill ended, and what to do next. */
export function describeEnding(report: Pick<AiBackfillReport, 'stop' | 'reason'>): string {
  switch (report.stop) {
    case 'done':
      return 'done: no posting in this range is left to read';
    case 'limit':
      return 'stopped at --limit; run it again to go on';
    case 'cap':
      return 'stopped at the daily cap; run it again after 00:00 UTC';
    case 'stopped':
      return 'stopped as asked; run it again to go on';
    case 'unavailable':
      return `stopped: ${report.reason}`;
    case 'failing':
      return `stopped, the last calls all failed: ${report.reason}`;
  }
}
