import { AUTOFILL_FAILURES, type AutofillFailure, type AutofillRun } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { viewOf } from './view';

const run = (change: Partial<AutofillRun> = {}): AutofillRun => ({
  state: 'filled',
  failure: null,
  filled: 17,
  total: 17,
  needsYou: [],
  startedAt: '2026-12-10T08:00:00.000Z',
  updatedAt: '2026-12-10T08:00:20.000Z',
  ...change,
});
const failed = (failure: AutofillFailure) => run({ state: 'failed', failure, filled: 3 });

describe('what a job says about its Autofill', () => {
  it('never run: the button alone', () => {
    expect(viewOf(undefined, null)).toMatchObject({
      button: 'Autofill',
      busy: false,
      status: null,
      ended: false,
      needsYou: [],
    });
  });

  it('filling, from the click on, then with the count so far', () => {
    for (const click of ['asking', 'started'] as const)
      expect(viewOf(click, null), click).toMatchObject({
        button: 'Filling…',
        busy: true,
        status: null,
      });
    const now = viewOf(undefined, run({ state: 'filling', filled: 5 }));
    expect(now).toMatchObject({ button: 'Filling…', busy: true, status: '5 of 17 filled so far' });
    expect(viewOf(undefined, run({ state: 'filling', filled: 0, total: 0 })).status).toBeNull();
  });

  it('a form already being filled says where', () => {
    expect(viewOf('already_filling', null)).toMatchObject({
      busy: true,
      status: 'This form is already being filled, in its own tab.',
    });
  });

  it('filled, nothing left: ready to review and submit', () => {
    expect(viewOf(undefined, run())).toMatchObject({
      button: 'Fill again',
      busy: false,
      status: 'Filled: ready for you to review and submit',
      problem: false,
      ended: true,
      filled: true,
    });
  });

  it('filled with questions left: how many, and which', () => {
    const some = run({ filled: 14, needsYou: ['Notice period?', 'Why us?', 'Pronouns'] });
    expect(viewOf(undefined, some)).toMatchObject({
      status: '14 of 17 filled, 3 need you',
      needsYou: ['Notice period?', 'Why us?', 'Pronouns'],
      ended: true,
    });
    expect(viewOf(undefined, run({ filled: 16, needsYou: ['Why us?'] })).status).toBe(
      '16 of 17 filled, 1 needs you',
    );
  });

  it('a bot check is for the user, on the page', () => {
    expect(viewOf(undefined, run({ state: 'needs_check', filled: 0 }))).toMatchObject({
      status: 'Solve the check on the page, then click Continue filling',
      busy: false,
      problem: false,
      ended: true,
      // Nothing to have applied with yet: Mark applied waits.
      filled: false,
    });
  });

  it('every failure has a reason of its own, in plain words, and Retry', () => {
    const said = AUTOFILL_FAILURES.map((failure) => {
      const view = viewOf(undefined, failed(failure));
      expect(view, failure).toMatchObject({
        button: 'Retry',
        busy: false,
        problem: true,
        ended: true,
      });
      expect(view.status, failure).not.toContain('_');
      return view.status;
    });
    expect(new Set(said).size).toBe(AUTOFILL_FAILURES.length);
    expect(viewOf(undefined, failed('sign_in_needed')).status).toContain(
      'This site needs an account: not supported yet',
    );
  });

  it('only a closed job offers Closed, and only a form Joblify cannot fill offers the posting', () => {
    const which = (offer: 'close' | 'posting') =>
      AUTOFILL_FAILURES.filter((f) => viewOf(undefined, failed(f)).offer === offer);
    expect(which('close')).toEqual(['job_closed']);
    expect(which('posting')).toEqual(['no_form', 'sign_in_needed']);
  });

  it('a click the extension did not take says why, whatever the run before it said', () => {
    expect(viewOf('not_connected', run())).toMatchObject({
      button: 'Retry',
      status: 'The extension is not connected to your account.',
      offer: 'connect',
      problem: true,
    });
    for (const click of ['failed', 'no_answer', 'silent'] as const)
      expect(viewOf(click, run()), click).toMatchObject({ button: 'Retry', problem: true });
    expect(viewOf('no_answer', null).status).not.toBe(viewOf('failed', null).status);
  });

  it('after Retry, the failure before it is gone at once', () => {
    expect(viewOf('asking', failed('timed_out'))).toMatchObject({
      button: 'Filling…',
      status: null,
      problem: false,
      offer: null,
      ended: false,
    });
  });
});
