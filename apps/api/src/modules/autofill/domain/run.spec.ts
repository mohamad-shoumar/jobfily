import type { AutofillReport, FormQuestion } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { nextRun, type StoredRun } from './run.js';

const T0 = new Date('2026-12-11T09:00:00Z');
const after = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const VISA: FormQuestion = {
  question: 'Will you need a visa?',
  kind: 'yes_no',
  required: true,
  options: ['Yes', 'No'],
};
const report = (over: Partial<AutofillReport> = {}): AutofillReport => ({
  state: 'filling',
  filled: 2,
  total: 9,
  needsYou: [],
  failure: null,
  ...over,
});
const run = (over: Partial<StoredRun> = {}): StoredRun => ({
  state: 'filling',
  failure: null,
  filled: 0,
  total: 0,
  needsYou: [],
  questions: [VISA],
  startedAt: T0,
  updatedAt: T0,
  ...over,
});

describe("what a report makes of a job's last run", () => {
  it('the first report starts a run, whatever it says', () => {
    expect(nextRun(null, report({ questions: [VISA] }), T0)).toEqual(
      run({ filled: 2, total: 9, questions: [VISA] }),
    );
    const failed = nextRun(null, report({ state: 'failed', failure: 'no_form' }), T0);
    expect(failed).toMatchObject({ state: 'failed', failure: 'no_form', startedAt: T0 });
  });

  it('while it goes, the run keeps when it started', () => {
    const next = nextRun(run(), report({ needsYou: ['Why us?'] }), after(5));
    expect(next).toMatchObject({ needsYou: ['Why us?'], startedAt: T0, updatedAt: after(5) });
    const check = nextRun(run(), report({ state: 'needs_check' }), after(5));
    expect(nextRun(check, report(), after(3604)).startedAt).toEqual(T0);
    expect(nextRun(run(), report({ state: 'filled' }), after(5)).startedAt).toEqual(T0);
  });

  it.each([
    ['filled', null],
    ['failed', 'no_form'],
  ] as const)('filling again after a run that is %s starts a new one', (state, failure) => {
    const next = nextRun(run({ state, failure }), report(), after(300));
    expect(next).toMatchObject({ state: 'filling', failure: null, startedAt: after(300) });
  });

  it('a run silent so long that it shows as timed out is over: filling again starts a new one', () => {
    expect(nextRun(run(), report(), after(119)).startedAt).toEqual(T0);
    expect(nextRun(run(), report(), after(120)).startedAt).toEqual(after(120));
    // Its own last word, come late, still belongs to it.
    expect(nextRun(run(), report({ state: 'filled' }), after(120)).startedAt).toEqual(T0);
  });

  it('a run left at a bot check for an hour is over: filling again starts a new one', () => {
    const check = run({ state: 'needs_check' });
    expect(nextRun(check, report(), after(3599)).startedAt).toEqual(T0);
    expect(nextRun(check, report(), after(3600)).startedAt).toEqual(after(3600));
  });

  it('the form’s questions are kept until a report gives them again, in a new run too', () => {
    const name: FormQuestion = { question: 'Name', kind: 'text', required: true, options: [] };
    expect(nextRun(run(), report(), after(5)).questions).toEqual([VISA]);
    expect(nextRun(run(), report({ questions: [] }), after(5)).questions).toEqual([VISA]);
    expect(nextRun(run({ state: 'filled' }), report(), after(5)).questions).toEqual([VISA]);
    expect(nextRun(run(), report({ questions: [name] }), after(5)).questions).toEqual([name]);
  });

  it('keeps every question left for the user, the long ones of a long list shortened', () => {
    const left = (needsYou: string[]) => nextRun(null, report({ needsYou }), T0).needsYou;
    const long = 'Why? '.repeat(60).trim();
    expect(left([long, 'Name'])).toEqual([long, 'Name']);
    const many = left(['Name', ...Array.from({ length: 99 }, () => long)]);
    expect(many).toHaveLength(100);
    expect(many.slice(0, 2)).toEqual(['Name', 'Why? Why? Why? Why? Why? Why?…']);
    expect(many.join('').length).toBeLessThanOrEqual(3000);
    // Never in the middle of a character, which the database could not keep.
    const faces = left(Array.from({ length: 100 }, () => 'x'.repeat(28) + '😀'.repeat(5)));
    expect(faces[0]).toBe('x'.repeat(28) + '…');
  });

  it('a clock a little behind never ends a run before it started', () => {
    expect(nextRun(run(), report(), after(-3)).updatedAt).toEqual(T0);
  });
});
