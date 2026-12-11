import type { WorkHistoryResponse } from '@jobfily/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Session, SessionContext } from '../session';
import { WorkHistoryEditor } from './WorkHistoryEditor';

// What the editor does when answers cross, or someone else saves meanwhile. The api is played here as
// it answers (a save based on an older history is 409 "changed"); the page against the real one is in
// e2e/tests/profile.spec.ts.

const history = (minute: number, ...companies: string[]): WorkHistoryResponse => ({
  work: companies.map((company) => ({
    company,
    title: 'Developer',
    location: null,
    start: null,
    end: null,
    current: false,
    description: null,
  })),
  education: [],
  updatedAt: new Date(Date.UTC(2026, 11, 10, 8, minute)).toISOString(),
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let stored: WorkHistoryResponse;
/** Holds back the next GET's answer, read when it was asked for, until it is called. */
let giveLate: (() => void) | null;
let holdNext: boolean;

beforeEach(() => {
  stored = history(0, 'OldCo');
  giveLate = null;
  holdNext = false;
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      const { basedOn, ...next } = JSON.parse(init.body as string) as WorkHistoryResponse & {
        basedOn?: string | null;
      };
      if (basedOn !== undefined && basedOn !== stored.updatedAt)
        return json({ error: 'changed' }, 409);
      stored = {
        ...next,
        updatedAt: new Date(Date.parse(stored.updatedAt!) + 60_000).toISOString(),
      };
      return json(stored);
    }
    const answer = json(stored);
    if (!holdNext) return answer;
    holdNext = false;
    return new Promise<Response>((resolve) => (giveLate = () => resolve(answer)));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(
    <SessionContext.Provider value={{ ended: vi.fn() } as unknown as Session}>
      <WorkHistoryEditor />
    </SessionContext.Provider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: /^Edit/ }));
}
const company = () => screen.getByRole('textbox', { name: 'Company' });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save work history' }));
const button = (name: RegExp) => screen.getByRole('button', { name });
const comeBack = () => window.dispatchEvent(new Event('focus'));
const companies = () => stored.work.map((job) => job.company);

async function type(text: string) {
  await userEvent.clear(company());
  await userEvent.type(company(), text);
}

describe('the work history editor', () => {
  it('an answer asked for before a save never puts the old history back', async () => {
    await open();
    await type('NewCo');
    holdNext = true;
    comeBack();
    await save();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'));
    giveLate!();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole('list')).toHaveTextContent('NewCo');
  });

  it('a save never wipes what someone else saved meanwhile: it says so, and a second Save replaces it', async () => {
    await open();
    await type('MyEdit');
    stored = history(5, 'OldCo', 'FromAssistant');
    await save();
    // Save stays in sight on a long page, so the keyboard goes to the notice and brings it there.
    await waitFor(() => expect(screen.getByText(/saved somewhere else/)).toHaveFocus());
    expect(companies()).toEqual(['OldCo', 'FromAssistant']);
    expect(company()).toHaveValue('MyEdit');
    await save();
    await waitFor(() => expect(companies()).toEqual(['MyEdit']));
    expect(screen.queryByText(/saved somewhere else/)).toBeNull();
  });

  it('after that refusal, Discard shows what was saved meanwhile', async () => {
    await open();
    await type('MyEdit');
    stored = history(5, 'OldCo', 'FromAssistant');
    await save();
    await screen.findByText(/saved somewhere else/);
    await userEvent.click(button(/^Discard/));
    expect(screen.getByRole('list')).toHaveTextContent('FromAssistant');
    expect(screen.queryByText(/saved somewhere else/)).toBeNull();
    expect(companies()).toEqual(['OldCo', 'FromAssistant']);
  });

  it('the first history is saved as based on none', async () => {
    stored = { work: [], education: [], updatedAt: null };
    render(
      <SessionContext.Provider value={{ ended: vi.fn() } as unknown as Session}>
        <WorkHistoryEditor />
      </SessionContext.Provider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Add a job' }));
    await type('MyEdit');
    await userEvent.type(screen.getByRole('textbox', { name: 'Job title' }), 'Developer');
    stored = history(5, 'FromAssistant');
    await save();
    expect(await screen.findByText(/saved somewhere else/)).toBeVisible();
    expect(companies()).toEqual(['FromAssistant']);
  });
});
