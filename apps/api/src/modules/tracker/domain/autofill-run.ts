import type { RunFailure, RunState } from '../../autofill/domain/vocabulary.js';
import { AUTOFILL_SILENT_SECONDS } from './vocabulary.js';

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

/**
 * The run as the user sees it: one still "filling" that has said nothing for
 * AUTOFILL_SILENT_SECONDS is failed, timed out (its tab or browser is gone, so no one is left to say
 * so). Only shown, never written: a word that comes late still counts.
 */
export function shownRun(run: AutofillRun, now: Date): AutofillRun {
  const silentMs = now.getTime() - run.updatedAt.getTime();
  return run.state === 'filling' && silentMs >= AUTOFILL_SILENT_SECONDS * 1000
    ? { ...run, state: 'failed', failure: 'timed_out' }
    : run;
}
