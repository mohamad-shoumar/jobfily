import type { SavedAnswer } from '@jobfily/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Session, SessionContext } from '../session';
import { SavedAnswers } from './SavedAnswers';

// What the list does when answers are saved elsewhere or cross. The api is played here; the page
// against the real one is in e2e/tests/profile.spec.ts.

const at = '2026-12-10T08:00:00.000Z';
const CALDER = { id: '7', title: 'Backend Engineer', company: 'Calder' };
let stored: Map<string, string>;
/** Where an answer for all jobs came from, by question. */
let sources: Map<string, { jobId: string; company: string }>;
/** The answers kept for one job only. */
let forJobs: { question: string; answer: string; job: typeof CALDER }[];
/** What was asked of the api, as "PUT /me/answers {...}". */
let calls: string[];
/** Holds back the answer to the next PUT until it is called. */
let giveLate: (() => void) | null;
let holdNextSave: boolean;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  stored = new Map([
    ['Why remote?', 'Quiet'],
    ['Notice period?', 'Two weeks'],
  ]);
  sources = new Map();
  forJobs = [];
  calls = [];
  giveLate = null;
  holdNextSave = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const method = init?.method ?? 'GET';
    if (method !== 'GET')
      calls.push(`${method} ${pathname} ${(init?.body as string) ?? ''}`.trim());
    const job = /^\/api\/me\/applications\/(\d+)\/answers$/.exec(pathname)?.[1];
    if (job !== undefined) {
      const mine = (a: (typeof forJobs)[number], question: string | null) =>
        a.job.id === job && a.question === question;
      if (method === 'DELETE') {
        forJobs = forJobs.filter((a) => !mine(a, searchParams.get('question')));
        return new Response(null, { status: 204 });
      }
      const { question, answer } = JSON.parse(init!.body as string) as SavedAnswer;
      const kept = { question, answer, job: CALDER };
      forJobs = forJobs.some((a) => mine(a, question))
        ? forJobs.map((a) => (mine(a, question) ? kept : a))
        : [...forJobs, kept];
      return json({ question, answer, updatedAt: at });
    }
    if (pathname.endsWith('/me/job-answers'))
      return json({ answers: forJobs.map((a) => ({ ...a, updatedAt: at, source: null })) });
    if (method === 'DELETE') {
      stored.delete(searchParams.get('question')!);
      return new Response(null, { status: 204 });
    }
    if (method === 'PUT') {
      const { question, answer, fromJob } = JSON.parse(init!.body as string) as SavedAnswer & {
        fromJob?: string;
      };
      if (fromJob !== undefined && /Calder/.test(question + answer))
        return json({ error: 'Bad Request', problems: ['question: about one company only'] }, 400);
      stored.set(question, answer);
      if (fromJob !== undefined) sources.set(question, { jobId: fromJob, company: 'Calder' });
      const saved = json({
        question,
        answer,
        updatedAt: at,
        source: sources.get(question) ?? null,
      });
      if (!holdNextSave) return saved;
      holdNextSave = false;
      return new Promise<Response>((resolve) => (giveLate = () => resolve(saved)));
    }
    return json({
      answers: [...stored].map(([question, answer]) => ({
        question,
        answer,
        updatedAt: at,
        source: sources.get(question) ?? null,
      })),
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(
    <SessionContext.Provider value={{ ended: vi.fn() } as unknown as Session}>
      <SavedAnswers />
    </SessionContext.Provider>,
  );
  await screen.findByText('Quiet');
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const box = (name: string) => screen.getByRole('textbox', { name });
const comeBack = () => window.dispatchEvent(new Event('focus'));

describe('the saved answers', () => {
  it('Edit on another answer keeps what is being typed in the first', async () => {
    await open();
    await userEvent.click(button(/^Edit\s*Why remote/));
    await userEvent.type(box('Why remote?'), ' and focus');
    await userEvent.click(button(/^Edit\s*Notice period/));
    expect(box('Notice period?')).toHaveFocus();
    expect(box('Why remote?')).toHaveValue('Quiet and focus');
  });

  it('coming back to the page shows what was saved elsewhere meanwhile', async () => {
    await open();
    stored.set('Why remote?', 'Saved from a form');
    stored.set('Pronouns?', 'They/them');
    comeBack();
    expect(await screen.findByText('Saved from a form')).toBeVisible();
    expect(screen.getByText('They/them')).toBeVisible();
  });

  it('an answer being typed stays when it was saved or deleted elsewhere, and says so', async () => {
    await open();
    await userEvent.click(button(/^Edit\s*Why remote/));
    await userEvent.type(box('Why remote?'), ' and focus');
    stored.set('Why remote?', 'Saved from a form');
    comeBack();
    expect(await screen.findByText(/saved somewhere else/)).toBeVisible();
    expect(box('Why remote?')).toHaveValue('Quiet and focus');
    stored.delete('Why remote?');
    stored.set('Pronouns?', 'They/them');
    comeBack();
    await screen.findByText('They/them');
    expect(box('Why remote?')).toHaveValue('Quiet and focus');
  });

  it('an answer opened but not changed takes over what was saved elsewhere', async () => {
    await open();
    await userEvent.click(button(/^Edit\s*Why remote/));
    stored.set('Why remote?', 'Saved from a form');
    comeBack();
    await waitFor(() => expect(box('Why remote?')).toHaveValue('Saved from a form'));
  });

  it('an answer deleted while another is being saved does not come back', async () => {
    await open();
    await userEvent.click(button(/^Edit\s*Why remote/));
    await userEvent.type(box('Why remote?'), ' and focus');
    holdNextSave = true;
    await userEvent.click(button('Save'));
    await userEvent.click(button(/^Delete\s*Notice period/));
    await screen.findByText('Answer deleted.');
    giveLate!();
    const list = screen.getByRole('list');
    await waitFor(() => expect(within(list).queryByRole('textbox')).toBeNull());
    expect(list).toHaveTextContent('Quiet and focus');
    expect(list).not.toHaveTextContent('Notice period?');
  });
});

describe('where each answer is kept', () => {
  beforeEach(() => {
    sources.set('Notice period?', { jobId: '7', company: 'Calder' });
    forJobs = [
      // Saved from a form for all jobs: kept for that job too.
      { question: 'Notice period?', answer: 'Two weeks', job: CALDER },
      { question: 'Why Calder?', answer: 'Your robots.', job: CALDER },
      { question: 'Years of Go?', answer: '4', job: CALDER },
    ];
  });
  const forJob = () => screen.getByRole('region', { name: 'Only for Backend Engineer at Calder' });
  const forAll = () => screen.getByRole('region', { name: 'For all jobs' });

  it('says whether an answer is for all jobs, and where it came from, or for one job; one kept for both is shown once', async () => {
    await open();
    expect(within(forAll()).getByText('Two weeks')).toBeVisible();
    expect(within(forAll()).getByText('Saved at Calder')).toBeVisible();
    expect(within(forJob()).getByText('Your robots.')).toBeVisible();
    expect(screen.getAllByText('Two weeks')).toHaveLength(1);
  });

  it('Use for all jobs keeps a job’s answer for every job, from that job', async () => {
    await open();
    await userEvent.click(
      within(forJob()).getByRole('button', { name: /^Use for all jobs\s*Years of Go/ }),
    );
    await waitFor(() => expect(within(forAll()).getByText('4')).toBeVisible());
    expect(calls).toEqual([
      'PUT /api/me/answers {"question":"Years of Go?","answer":"4","fromJob":"7"}',
    ]);
    expect(screen.getAllByText('4')).toHaveLength(1);
  });

  it('an answer about the company stays with its job, and the page says why', async () => {
    await open();
    await userEvent.click(
      within(forJob()).getByRole('button', { name: /^Use for all jobs\s*Why Calder/ }),
    );
    expect(await screen.findByText(/about Calder/)).toBeVisible();
    expect(within(forJob()).getByText('Your robots.')).toBeVisible();
  });

  it('Use for one job only moves an answer from all jobs to the job it came from', async () => {
    await open();
    expect(
      within(forAll()).queryByRole('button', { name: /^Use for .* only\s*Why remote/ }),
    ).toBeNull();
    await userEvent.click(
      within(forAll()).getByRole('button', { name: /^Use for Calder only\s*Notice period/ }),
    );
    await waitFor(() => expect(within(forJob()).getByText('Two weeks')).toBeVisible());
    expect(within(forAll()).queryByText('Two weeks')).toBeNull();
    expect(calls).toEqual([
      'PUT /api/me/applications/7/answers {"question":"Notice period?","answer":"Two weeks"}',
      'DELETE /api/me/answers',
    ]);
  });

  it('a job’s answer can be changed and deleted', async () => {
    await open();
    await userEvent.click(within(forJob()).getByRole('button', { name: /^Edit\s*Why Calder/ }));
    await userEvent.clear(box('Why Calder?'));
    await userEvent.type(box('Why Calder?'), 'Your arms.');
    await userEvent.click(button('Save'));
    expect(await within(forJob()).findByText('Your arms.')).toBeVisible();
    await userEvent.click(within(forJob()).getByRole('button', { name: /^Delete\s*Why Calder/ }));
    await waitFor(() => expect(within(forJob()).queryByText('Your arms.')).toBeNull());
    expect(calls).toEqual([
      'PUT /api/me/applications/7/answers {"question":"Why Calder?","answer":"Your arms."}',
      'DELETE /api/me/applications/7/answers',
    ]);
  });
});
