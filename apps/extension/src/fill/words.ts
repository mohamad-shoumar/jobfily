import type { AutofillFailure } from '@jobfily/shared';
import { counts, needsYou } from './run';
import type { Run } from './stored';

/** What the user reads about a run, in the bar and in notifications. */

const FAILED: Record<AutofillFailure, { title: string; next: string }> = {
  job_closed: {
    title: 'This job is closed',
    next: 'The company no longer takes applications for it.',
  },
  no_form: {
    title: 'No application form found',
    next: 'Open the form on this page, then click Continue filling.',
  },
  sign_in_needed: {
    title: 'This site wants you to sign in',
    next: 'Sign in, open the form, then click Continue filling.',
  },
  timed_out: {
    title: 'Autofill stopped: the page took too long',
    next: 'What is filled stays. Click Continue filling to try the rest.',
  },
  no_access: {
    title: 'Jobfily may not fill forms on this site',
    next: 'Allow other job sites in the extension’s options, then click Autofill again.',
  },
  tab_closed: {
    title: 'Autofill stopped: you left the form',
    next: 'Go back to it and click Continue filling, or click Autofill on the job.',
  },
  unexpected: {
    title: 'Autofill did not work',
    next: 'Click Autofill on the job to try again.',
  },
};

export interface Words {
  title: string;
  next: string;
}

export function words(run: Run): Words {
  switch (run.state) {
    case 'filling':
      return { title: 'Filling the form…', next: 'You check it and submit it yourself.' };
    case 'needs_check':
      return {
        title: 'This site wants to know you are human',
        next: 'Solve the check, then click Continue filling.',
      };
    case 'failed':
      return FAILED[run.failure ?? 'unexpected'];
    case 'filled': {
      const { filled, total } = counts(run);
      const left = needsYou(run).length;
      const onward = 'press Next yourself; the next page is filled when it opens.';
      if (left === 0 && run.hasNext)
        return { title: 'This page is filled', next: `Check it and ${onward}` };
      if (left === 0)
        return {
          title: 'Ready for you to review and submit',
          next: `${filled} of ${total} filled.`,
        };
      return {
        title: `${filled} of ${total} filled, ${left} ${left === 1 ? 'needs' : 'need'} you`,
        next: run.hasNext
          ? `Answer what is left and ${onward}`
          : 'Answer what is left, check the form and submit it.',
      };
    }
  }
}

export const jobName = (run: Run) =>
  run.title === '' ? 'Your application' : `${run.title} at ${run.company}`;

export const WENT_THROUGH = 'Did it go through?';
/** An answer the user typed could not be kept: it stays in the form all the same. */
export const NOT_SAVED = 'Could not save your answer to Joblify. It stays in the form.';
/** Undo could not reach Joblify: the answer is still saved, and Undo is offered again. */
export const NOT_TAKEN_BACK =
  'Could not reach Joblify, so your answer is still saved. Try Undo again.';
