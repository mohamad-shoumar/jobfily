import type { FormQuestion } from '@jobfily/shared';
import type { StoredRun } from '../../domain/run.js';

/** Port, per user (data rule 7): the last fill of each job's form, kept with the job's card. */
export interface RunStore {
  /**
   * Saves what `update` makes of the job's last run (null: there was none) and gives it back, holding
   * the card so two reports take turns. Null when the user has no card for the job.
   */
  change(
    userId: string,
    jobId: string,
    update: (before: StoredRun | null) => StoredRun,
  ): Promise<StoredRun | null>;
  /** The form's questions as the last runs saw them; none when no run did. */
  questions(userId: string, jobId: string): Promise<FormQuestion[]>;
}
