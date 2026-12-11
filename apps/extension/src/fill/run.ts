import {
  type AutofillFailure,
  type AutofillReport,
  type FormQuestion,
  questionKey,
} from '@jobfily/shared';
import type { PageResult } from '../form/types';
import type { Note, Page, Run } from './stored';

/** A page that says nothing for this long while it is filled has failed. */
export const FILL_LIMIT_MS = 60_000;
/** After the user's submit click, the site has this long to show its success page. */
export const SENT_LIMIT_MS = 30_000;

export const NO_NOTE: Note = {
  clickedAt: null,
  wentAt: null,
  denied: false,
  typed: [],
  ready: false,
  settled: [],
};
export const hasOffer = (note: Note) =>
  note.typed.length > 0 && (note.ready || note.clickedAt !== null);

export function newRun(id: string, jobId: string, now: number): Run {
  return {
    id,
    jobId,
    title: '',
    company: '',
    tabId: null,
    posting: null,
    form: null,
    begun: false,
    away: false,
    state: 'filling',
    failure: null,
    attempt: 1,
    deadline: now + FILL_LIMIT_MS,
    reportedAt: 0,
    untold: 0,
    pages: [],
    hasNext: false,
    asking: false,
    applied: false,
  };
}

/** Whether a fill is at work on it now. */
export const isFilling = (run: Run, now: number) => run.state === 'filling' && now < run.deadline;

export const fail = (run: Run, failure: AutofillFailure): Run => ({
  ...run,
  state: 'failed',
  failure,
});

/** Fills (again): the page on screen starts over, what earlier pages gave is kept. */
export const refill = (run: Run, now: number): Run => ({
  ...run,
  state: 'filling',
  failure: null,
  attempt: run.attempt + 1,
  deadline: now + FILL_LIMIT_MS,
});

/** Two reads of one page, rather than two pages: most questions are the same. */
function samePage(a: Page, b: Page): boolean {
  const keys = new Set(a.questions.map((q) => questionKey(q.question)));
  const shared = b.questions.filter((q) => keys.has(questionKey(q.question))).length;
  return a.origin === b.origin && shared * 2 > Math.max(a.questions.length, b.questions.length);
}

/** The run after one page. */
export function afterPage(run: Run, result: PageResult, origin: string): Run {
  switch (result.page) {
    case 'job_closed':
      return fail(run, 'job_closed');
    case 'sign_in':
      return fail(run, 'sign_in_needed');
    case 'bot_check':
      return { ...run, state: 'needs_check', failure: null };
    case 'no_form':
      // After the form's pages: a summary to read, or a last step with nothing to fill.
      if (run.pages.length > 0) return { ...run, state: 'filled', failure: null, hasNext: false };
      return fail(run, 'no_form');
    case 'submitted':
      return fail(run, 'no_form');
    case 'form': {
      const page: Page = {
        origin,
        filled: result.filled,
        total: result.total,
        needsYou: result.needsYou,
        questions: result.questions,
      };
      const last = run.pages.at(-1);
      const before = last && samePage(last, page) ? run.pages.slice(0, -1) : run.pages;
      return {
        ...run,
        pages: [...before, page],
        hasNext: result.hasNext,
        state: 'filled',
        failure: null,
      };
    }
  }
}

/** The questions the form still leaves to the user, required ones first on each page. */
export const needsYou = (run: Run) => run.pages.flatMap((page) => page.needsYou);

export function counts(run: Run): { filled: number; total: number } {
  const sum = (of: 'filled' | 'total') => run.pages.reduce((n, page) => n + page[of], 0);
  const total = Math.min(sum('total'), 1000);
  return { filled: Math.min(sum('filled'), total), total };
}

/** Jobfily takes no report longer than 100 KB; the rest is room for the headers of the JSON. */
const MAX_REPORT_BYTES = 90_000;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Text Jobfily can store, cut to a length: no NUL, no half of a character. */
const text = (value: string, max: number) =>
  value.replaceAll('\0', '').trim().slice(0, max).toWellFormed().trim();

const NEXT_PAGE = 'The next page of the form';

/** What Jobfily is told, within the limits it accepts. */
export function toReport(run: Run): AutofillReport {
  const left = needsYou(run).map((need) => text(need.question, 300));
  // Else the job's card would call the form ready to submit.
  if (run.state === 'filled' && run.hasNext) left.push(NEXT_PAGE);
  const report: AutofillReport = {
    state: run.state,
    failure: run.failure,
    ...counts(run),
    needsYou: left.filter((question) => question !== '').slice(0, 100),
  };
  if (run.pages.length === 0) return report;
  const questions = run.pages.flatMap((page) => page.questions).slice(0, 200);
  // A list of every country or school is most of a long form; it goes first.
  for (const most of [300, 50, 10, 0]) {
    const cut = questions.map((q) => ({ ...q, options: q.options.slice(0, most) }));
    if (bytes({ ...report, questions: cut }) < MAX_REPORT_BYTES)
      return { ...report, questions: cut };
  }
  return report;
}

/** A page's questions as Jobfily accepts them: too long ones cut, empty ones left out. */
export const cleanQuestions = (questions: PageResult['questions']): FormQuestion[] =>
  questions
    .map(({ question, kind, required, options }) => ({
      question: text(question, 1000),
      kind,
      required,
      options: options
        .map((option) => text(option, 300))
        .filter((option) => option !== '')
        .slice(0, 300),
    }))
    .filter(({ question }) => question !== '');
