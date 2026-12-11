import type { Application, AutofillRun, SavedAnswer } from '@jobfily/shared';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutofillProvider } from '../autofill/AutofillProvider';
import { type Session, SessionContext } from '../session';
import { Tracker } from './Tracker';

// One card: which button stands out, its answers, and the keyboard. The api is played here; the board
// against the real one is in e2e/tests/tracker.spec.ts.

const at = new Date().toISOString();
const card = (change: Partial<Application> = {}): Application => ({
  jobId: '1',
  title: 'Job 1',
  company: 'Example Labs',
  url: 'https://example.com/jobs/1',
  jobStatus: 'open',
  arrangement: null,
  countries: [],
  stage: 'saved',
  closedReason: null,
  savedAt: at,
  appliedAt: null,
  appliedHow: null,
  stageChangedAt: at,
  autofill: null,
  keptAnswers: 0,
  ...change,
});
const run = (change: Partial<AutofillRun>): AutofillRun => ({
  state: 'filled',
  failure: null,
  filled: 3,
  total: 3,
  needsYou: [],
  startedAt: at,
  updatedAt: at,
  ...change,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let shown: Application;
let answers: SavedAnswer[] | null;
let removed: boolean;

beforeEach(() => {
  shown = card();
  answers = [];
  removed = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      removed = true;
      return new Response(null, { status: 204 });
    }
    if (url === '/api/me/applications/1/answers')
      return answers === null ? json({}, 503) : json({ answers });
    return json({ applications: [shown] });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(change: Partial<Application> = {}) {
  shown = card(change);
  render(
    <SessionContext.Provider value={{ ended: vi.fn() } as unknown as Session}>
      <AutofillProvider me={{ email: 'sam@example.com' }}>
        <Tracker />
      </AutofillProvider>
    </SessionContext.Provider>,
  );
  return within(await screen.findByRole('article', { name: 'Job 1' }));
}

describe('a saved card', () => {
  it('Mark applied stands out once the form is filled, never while it waits at a check', async () => {
    const filled = await open({ autofill: run({}) });
    expect(filled.getByRole('button', { name: 'Mark applied' })).toHaveClass('primary');
    cleanup();
    const waiting = await open({ autofill: run({ state: 'needs_check', filled: 0 }) });
    expect(waiting.getByRole('button', { name: 'Mark applied' })).not.toHaveClass('primary');
  });

  it('its answers are read when they are opened, and again after a failure', async () => {
    answers = null;
    const one = await open({ keptAnswers: 1 });
    await userEvent.click(one.getByText('1 answer for Example Labs only'));
    expect(await one.findByRole('alert')).toHaveTextContent('not answering right now');
    answers = [{ question: 'Why us?', answer: 'Because of the boats.', updatedAt: at }];
    await userEvent.click(one.getByRole('button', { name: 'Try again' }));
    expect(await one.findByText('Because of the boats.')).toBeVisible();
  });
});

describe('Remove, with the keyboard', () => {
  it('goes to Keep, which says what is asked, and back to Remove', async () => {
    const one = await open({ stage: 'applied', appliedAt: at, appliedHow: 'by_hand' });
    act(() => one.getByRole('button', { name: 'Remove' }).focus());
    await userEvent.keyboard('{Enter}');
    const keep = one.getByRole('button', { name: 'Keep' });
    expect(keep).toHaveFocus();
    expect(keep).toHaveAccessibleDescription(/cannot be undone/);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(one.getByRole('button', { name: 'Remove' })).toHaveFocus());
    expect(removed).toBe(false);
  });
});
