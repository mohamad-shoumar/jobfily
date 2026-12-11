import type { AutofillReport, FormQuestion } from '@jobfily/shared';
import { type AutofillRun, shownRun } from '../../tracker/domain/autofill-run.js';

/** The last fill of a job's form, with the form's questions as the extension saw them. */
export interface StoredRun extends AutofillRun {
  questions: FormQuestion[];
}

const isOver = (run: AutofillRun, now: Date): boolean =>
  ['filled', 'failed'].includes(shownRun(run, now).state);

/**
 * The run after a report. "Filling", once the last run is over or shown as timed out, is the user
 * trying again: a new run with its own start. Anything else continues the run. The form's questions
 * are kept until a report gives them again.
 */
export function nextRun(before: StoredRun | null, report: AutofillReport, now: Date): StoredRun {
  const isNew = before === null || (report.state === 'filling' && isOver(before, now));
  const startedAt = isNew ? now : before.startedAt;
  return {
    state: report.state,
    failure: report.failure,
    filled: report.filled,
    total: report.total,
    needsYou: report.needsYou,
    questions: report.questions?.length ? report.questions : (before?.questions ?? []),
    startedAt,
    // Another process's clock may be a little behind the one that started the run.
    updatedAt: now < startedAt ? startedAt : now,
  };
}
