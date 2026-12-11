import type { AiBackfillReport } from '../application/ai-backfill.js';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why a backfill ended, and what to do next. */
export function describeEnding(report: AiBackfillReport): string {
  const { failed, boardsFailed } = report;
  switch (report.stop) {
    case 'done': {
      const missed = [
        ...(boardsFailed > 0
          ? [`${count(boardsFailed, 'board', 'boards')} could not be fetched`]
          : []),
        ...(failed > 0 ? [`${count(failed, 'call', 'calls')} failed`] : []),
      ];
      return missed.length === 0
        ? 'done: no posting in this range is left to read'
        : `went through the whole list, but ${missed.join(' and ')}: run it again to read the rest`;
    }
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

/** 1 when the model could not be used, or when nothing was read because something failed; else 0. */
export const exitStatus = ({ stop, read, failed, boardsFailed }: AiBackfillReport): 0 | 1 =>
  stop === 'unavailable' || stop === 'failing' || (read === 0 && failed + boardsFailed > 0) ? 1 : 0;
