import type { FormQuestion } from '@jobfily/shared';
import type { FillJob } from './fill-jobs.js';

/** Port: what a job site itself says its form asks, without opening the form. */
export interface FormQuestionSource {
  /**
   * Null when the site does not say, or cannot be asked; 'busy' when this user, or too many at once,
   * wait for a form already. Never throws.
   */
  read(job: FillJob, userId: string): Promise<FormQuestion[] | 'busy' | null>;
}
