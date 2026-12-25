import type { AutofillFailure, AutofillRun, ExtensionAutofill } from '@jobfily/shared';

/** What a job says about its Autofill, in words, and what it offers to do next. */

/**
 * The last click on Autofill, until the extension's first report takes its place. asking: no answer
 * yet. no_answer: it never gave one. silent: it started, and nothing was heard of it since.
 */
export type Click = 'asking' | ExtensionAutofill['result'] | 'no_answer' | 'silent';

export interface View {
  button: 'Autofill' | 'Filling…' | 'Retry' | 'Fill again';
  /** A fill is at work: the button waits. */
  busy: boolean;
  /** How it goes, or went; null when there is nothing to add to the button. */
  status: string | null;
  /** Something did not work. */
  problem: boolean;
  /** What helps with that, beside the button. */
  offer: 'connect' | 'posting' | 'close' | null;
  /** A fill got somewhere, so the user may have applied. */
  ended: boolean;
  /** The last fill is done: Mark applied is what comes next. */
  filled: boolean;
  /** The questions left for the user. */
  needsYou: string[];
}

const FAILURES: Record<AutofillFailure, { status: string; offer?: View['offer'] }> = {
  job_closed: { status: 'This job is no longer open.', offer: 'close' },
  no_form: { status: 'No application form was found on the posting’s page.', offer: 'posting' },
  sign_in_needed: {
    status: 'This site needs an account: not supported yet. Apply on the site itself.',
    offer: 'posting',
  },
  timed_out: { status: 'The form took too long to fill.' },
  no_access: {
    status:
      'The extension may not fill forms on this site. Allow other job sites in its options, then retry.',
  },
  tab_closed: { status: 'You closed or left the form before it was filled.' },
  unexpected: { status: 'Something went wrong while filling the form.' },
};

const NOT_TAKEN: Partial<Record<Click, { status: string; offer?: View['offer'] }>> = {
  not_connected: {
    status: 'The extension is not connected to your account.',
    offer: 'connect',
  },
  failed: { status: 'The extension could not start filling.' },
  no_answer: {
    status: 'The extension did not answer. Check that it is switched on in this browser.',
  },
  silent: FAILURES.timed_out,
};

const problem = (
  { status, offer = null }: { status: string; offer?: View['offer'] },
  ended: boolean,
): View => ({
  button: 'Retry',
  busy: false,
  status,
  problem: true,
  offer,
  ended,
  filled: false,
  needsYou: [],
});

const filling = (status: string | null): View => ({
  button: 'Filling…',
  busy: true,
  status,
  problem: false,
  offer: null,
  ended: false,
  filled: false,
  needsYou: [],
});

export function viewOf(click: Click | undefined, run: AutofillRun | null): View {
  const notTaken = click && NOT_TAKEN[click];
  if (notTaken) return problem(notTaken, run !== null || click === 'silent');
  if (click)
    return filling(
      click === 'already_filling' ? 'This form is already being filled, in its own tab.' : null,
    );
  if (run === null) return { ...filling(null), button: 'Autofill', busy: false };
  const { filled, total, needsYou } = run;
  const stopped = { button: 'Fill again', busy: false, problem: false, offer: null } as const;
  switch (run.state) {
    case 'filling':
      return filling(total > 0 ? `${filled} of ${total} filled so far` : null);
    case 'failed':
      return problem(FAILURES[run.failure ?? 'unexpected'], true);
    case 'needs_check':
      return {
        ...stopped,
        status: 'Solve the check on the page, then click Continue filling',
        ended: true,
        filled: false,
        needsYou,
      };
    case 'filled':
      return {
        ...stopped,
        status:
          needsYou.length === 0
            ? 'Filled: ready for you to review and submit'
            : `${filled} of ${total} filled, ${needsYou.length} ${needsYou.length === 1 ? 'needs' : 'need'} you`,
        ended: true,
        filled: true,
        needsYou,
      };
  }
}
