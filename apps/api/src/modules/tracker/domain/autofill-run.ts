import type { RunFailure, RunState } from '../../autofill/domain/vocabulary.js';
import { AUTOFILL_CHECK_SILENT_SECONDS, AUTOFILL_SILENT_SECONDS } from './vocabulary.js';

/** How the last Autofill of a card's form went. */
export interface AutofillRun {
  state: RunState;
  failure: RunFailure | null;
  filled: number;
  total: number;
  /** The questions left for the user. */
  needsYou: string[];
  startedAt: Date;
  updatedAt: Date;
}

/** How long a run that is not over may say nothing before its tab or browser is taken for gone. */
const SILENT_SECONDS: Partial<Record<RunState, number>> = {
  filling: AUTOFILL_SILENT_SECONDS,
  needs_check: AUTOFILL_CHECK_SILENT_SECONDS,
};

/**
 * The run as the user sees it: one still at work, or at a bot check, that has been silent too long is
 * failed, timed out (no one is left to say so). Only shown, never written: a word that comes late
 * still counts.
 */
export function shownRun(run: AutofillRun, now: Date): AutofillRun {
  const silentMs = now.getTime() - run.updatedAt.getTime();
  return silentMs >= (SILENT_SECONDS[run.state] ?? Infinity) * 1000
    ? { ...run, state: 'failed', failure: 'timed_out' }
    : run;
}
