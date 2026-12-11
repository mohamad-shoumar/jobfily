import {
  AUTOFILL_FAILURES,
  AUTOFILL_STATES,
  type AutofillFailure,
  type AutofillReport,
  FormQuestion,
  questionKey,
} from '@jobfily/shared';
import { z } from 'zod';
import type { PageResult } from '../form/types';

/** A page that says nothing for this long while it is filled has failed. */
export const FILL_LIMIT_MS = 60_000;
/** After the user's submit click, the site has this long to show its success page. */
export const SENT_LIMIT_MS = 30_000;

const Page = z.object({
  origin: z.string(),
  filled: z.number(),
  total: z.number(),
  needsYou: z.array(z.object({ id: z.string(), question: z.string(), required: z.boolean() })),
  questions: z.array(FormQuestion),
});
type Page = z.infer<typeof Page>;

/**
 * One Autofill of one job, kept in storage.session: the service worker writes it, the tab's bar shows
 * it. A content script can read that storage, so nothing secret is in here: no token, profile or CV.
 */
export const Run = z.object({
  /** New for each start, so a message from an earlier try of the same job changes nothing. */
  id: z.string(),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  /** Null until the form's tab is open, and once it is closed. */
  tabId: z.number().nullable(),
  state: z.enum(AUTOFILL_STATES),
  failure: z.enum(AUTOFILL_FAILURES).nullable(),
  /** Goes up with each Continue filling: the page fills once for each. */
  attempt: z.number(),
  /** While filling: the moment it counts as failed if the page says nothing more. */
  deadline: z.number(),
  reportedAt: z.number(),
  /** The form's pages so far, in order. */
  pages: z.array(Page),
  /** The form goes on after the last page filled. */
  hasNext: z.boolean(),
  /** Asking the user whether their application went through. */
  asking: z.boolean(),
  applied: z.boolean(),
});
export type Run = z.infer<typeof Run>;

/** One answer the user typed into a field Autofill left empty. */
export const Typed = z.object({
  question: z.string(),
  answer: z.string(),
  /** About this company (isAboutCompany): never saved for all jobs. */
  aboutCompany: z.boolean(),
  /** Where it goes: for all jobs, or for this job only. */
  group: z.enum(['all', 'company']),
  /** Ticked. */
  save: z.boolean(),
});
export type Typed = z.infer<typeof Typed>;

/**
 * What the form's page writes down itself, beside the run: a message to a sleeping worker is lost
 * when the page goes away at once, as it does after a submit click.
 */
export const Note = z.object({
  /** The user's own click on the form's submit button. */
  clickedAt: z.number().nullable(),
  /** Answers to offer to save. */
  typed: z.array(Typed),
  /** The user is done typing: offer now. */
  ready: z.boolean(),
  /** Answers already saved or turned down here: not offered again. */
  settled: z.array(z.string()),
});
export type Note = z.infer<typeof Note>;

export const NO_NOTE: Note = { clickedAt: null, typed: [], ready: false, settled: [] };
export const hasOffer = (note: Note) =>
  note.typed.length > 0 && (note.ready || note.clickedAt !== null);

export function newRun(id: string, jobId: string, now: number): Run {
  return {
    id,
    jobId,
    title: '',
    company: '',
    tabId: null,
    state: 'filling',
    failure: null,
    attempt: 1,
    deadline: now + FILL_LIMIT_MS,
    reportedAt: 0,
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

/** The run after one page. `goingOn`: the form's next page is being opened. */
export function afterPage(
  run: Run,
  result: PageResult,
  { origin, goingOn, now }: { origin: string; goingOn: boolean; now: number },
): Run {
  switch (result.page) {
    case 'job_closed':
      return fail(run, 'job_closed');
    case 'sign_in':
      return fail(run, 'sign_in_needed');
    case 'bot_check':
      return { ...run, state: 'needs_check', failure: null };
    case 'no_form':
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
        state: goingOn ? 'filling' : 'filled',
        failure: null,
        deadline: now + FILL_LIMIT_MS,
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

/** What Jobfily is told, within the limits it accepts. */
export function toReport(run: Run): AutofillReport {
  const report: AutofillReport = {
    state: run.state,
    failure: run.failure,
    ...counts(run),
    needsYou: needsYou(run)
      .map((need) => text(need.question, 300))
      .filter((question) => question !== '')
      .slice(0, 100),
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
export function cleanQuestions(questions: PageResult['questions']): FormQuestion[] {
  return questions.flatMap((question) => {
    const clean = FormQuestion.safeParse({
      ...question,
      question: text(question.question, 1000),
      options: question.options
        .map((option) => text(option, 300))
        .filter((option) => option !== '')
        .slice(0, 300),
    });
    return clean.success ? [clean.data] : [];
  });
}
