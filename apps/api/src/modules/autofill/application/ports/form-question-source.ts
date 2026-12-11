import type { FormQuestion } from '@jobfily/shared';
import type { FillJob } from './fill-jobs.js';

/** Port: what a job site itself says its form asks, without opening the form. */
export interface FormQuestionSource {
  /** Null when the site does not say, or cannot be asked. Never throws. */
  read(job: FillJob): Promise<FormQuestion[] | null>;
}
