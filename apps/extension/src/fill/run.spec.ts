import { AutofillReport } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import type { PageResult } from '../form/types';
import { afterPage, cleanQuestions, counts, fail, newRun, refill, toReport } from './run';
import { words } from './words';

const NOW = Date.parse('2026-12-11T09:00:00Z');
const at = 'https://forms.example';
const ask = (question: string) => ({
  question,
  kind: 'text' as const,
  required: true,
  options: [],
});
const page = (over: Partial<PageResult> = {}): PageResult => ({
  page: 'form',
  filled: 2,
  total: 3,
  needsYou: [{ id: 'c', question: 'Why us?', required: true }],
  questions: [ask('Name'), ask('Email'), ask('Why us?')],
  hasNext: false,
  steps: [],
  ...over,
});
const run = newRun('r1', '42', NOW);

describe('a run after each page', () => {
  it('adds up the pages of a form, and the last one ends it', () => {
    const first = afterPage(run, page({ hasNext: true }), at);
    const second = afterPage(
      refill(first, NOW),
      page({ filled: 5, total: 5, needsYou: [], questions: [ask('City'), ask('Street')] }),
      at,
    );
    expect(second.state).toBe('filled');
    expect(counts(second)).toEqual({ filled: 7, total: 8 });
    expect(toReport(second).needsYou).toEqual(['Why us?']);
  });

  it('counts a page filled again once, as it is now', () => {
    const again = afterPage(
      refill(afterPage(run, page(), at), NOW),
      page({ filled: 3, needsYou: [] }),
      at,
    );
    expect(counts(again)).toEqual({ filled: 3, total: 3 });
    expect(words(again).title).toBe('Ready for you to review and submit');
  });

  it('with a page to come says who presses Next, and never that the form is ready', () => {
    const first = afterPage(run, page({ filled: 3, needsYou: [], hasNext: true }), at);
    expect(words(first)).toEqual({
      title: 'This page is filled',
      next: 'Check it and press Next yourself; the next page is filled when it opens.',
    });
    expect(toReport(first).needsYou).toEqual(['The next page of the form']);
    expect(words(afterPage(run, page({ hasNext: true }), at)).next).toContain(
      'press Next yourself',
    );
  });

  it('says how many questions are left', () => {
    expect(words(afterPage(run, page({ filled: 14, total: 15 }), at)).title).toBe(
      '14 of 15 filled, 1 needs you',
    );
  });

  it.each([
    ['job_closed', 'job_closed'],
    ['sign_in', 'sign_in_needed'],
    ['no_form', 'no_form'],
    // A page that says "sent" after a fill alone: nobody submitted, so it is no form to fill.
    ['submitted', 'no_form'],
  ] as const)('a page that is %s fails the run as %s', (kind, failure) => {
    const after = afterPage(run, page({ page: kind, questions: [], filled: 0, total: 0 }), at);
    expect(after).toMatchObject({ state: 'failed', failure, applied: false });
  });

  it('is ready for review when a page without questions follows the form’s pages', () => {
    const first = afterPage(run, page({ hasNext: true }), at);
    const last = afterPage(first, page({ page: 'no_form', questions: [], total: 0 }), at);
    expect(last).toMatchObject({ state: 'filled', failure: null, hasNext: false });
    expect(last.pages).toHaveLength(1);
  });

  it('waits for the user on a bot check', () => {
    expect(afterPage(run, page({ page: 'bot_check' }), at).state).toBe('needs_check');
  });
});

describe('the report of a run', () => {
  it('keeps within what Jobfily accepts, however long the form', () => {
    const questions = Array.from({ length: 300 }, (_, i) => ({
      ...ask(`Question ${i} ${'é'.repeat(200)}`),
      options: ['', ' ', ...Array.from({ length: 250 }, (_, n) => `${n} ${'y'.repeat(900)}`)],
    }));
    const needsYou = questions.map(({ question }, i) => ({ id: `${i}`, question, required: true }));
    const long = afterPage(
      run,
      page({ questions: cleanQuestions(questions), needsYou, filled: 1300, total: 1200 }),
      at,
    );
    const report = toReport(long);
    expect(AutofillReport.safeParse(report).error).toBeUndefined();
    expect(report.needsYou).toHaveLength(100);
    // The api refuses a body over 100 KB whole: the card would stay at "filling".
    expect(Buffer.byteLength(JSON.stringify(report))).toBeLessThan(100_000);
  });

  it('loses the options of its longest lists before its questions', () => {
    const countries = Array.from({ length: 250 }, (_, n) => `Country ${n} ${'y'.repeat(200)}`);
    const questions = [1, 2, 3].map((n) => ({ ...ask(`Country ${n}?`), options: countries }));
    const report = toReport(afterPage(run, page({ questions, needsYou: [] }), at));
    expect(report.questions?.map((q) => q.question)).toEqual(questions.map((q) => q.question));
    expect(report.questions?.[0]?.options).toHaveLength(50);
  });

  it('has no text the database cannot hold', () => {
    const half = `${'x'.repeat(299)}\u{1f600}`;
    const report = toReport(
      afterPage(
        run,
        page({
          questions: cleanQuestions([ask('Why\0 us?')]),
          needsYou: [{ id: 'a', question: half, required: true }],
        }),
        at,
      ),
    );
    expect(report.questions?.[0]?.question).toBe('Why us?');
    expect(report.needsYou[0]?.isWellFormed()).toBe(true);
  });

  it('a failed run says why, and only a failed one', () => {
    expect(AutofillReport.safeParse(toReport(fail(run, 'timed_out'))).success).toBe(true);
    expect(toReport(refill(fail(run, 'timed_out'), NOW)).failure).toBeNull();
  });
});
