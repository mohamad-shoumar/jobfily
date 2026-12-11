import { describe, expect, it } from 'vitest';
import { type AutofillRun, shownRun } from './autofill-run.js';

const UPDATED = new Date('2026-12-10T08:00:00.000Z');
const after = (seconds: number) => new Date(UPDATED.getTime() + seconds * 1000);
const filling: AutofillRun = {
  state: 'filling',
  failure: null,
  filled: 4,
  total: 9,
  needsYou: ['Notice period?'],
  startedAt: new Date('2026-12-10T07:59:30.000Z'),
  updatedAt: UPDATED,
};

describe('how an Autofill run is shown', () => {
  it('filling, with a word in the last two minutes, is still filling', () => {
    expect(shownRun(filling, after(119))).toEqual(filling);
  });

  it('filling with no word for two minutes is shown as failed, timed out, its counts kept', () => {
    expect(shownRun(filling, after(120))).toEqual({
      ...filling,
      state: 'failed',
      failure: 'timed_out',
    });
  });

  it('one waiting at a bot check is shown so for an hour, then as timed out: its tab is long gone', () => {
    const check: AutofillRun = { ...filling, state: 'needs_check' };
    expect(shownRun(check, after(3599))).toEqual(check);
    expect(shownRun(check, after(3600))).toEqual({
      ...check,
      state: 'failed',
      failure: 'timed_out',
    });
  });

  it('a run that ended stays as it is however old', () => {
    const ended: AutofillRun[] = [
      { ...filling, state: 'filled' },
      { ...filling, state: 'failed', failure: 'no_form' },
    ];
    for (const run of ended) expect(shownRun(run, after(1_000_000)), run.state).toEqual(run);
  });
});
