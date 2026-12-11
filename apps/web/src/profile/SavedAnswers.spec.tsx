import type { SavedAnswer } from '@jobfily/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Session, SessionContext } from '../session';
import { SavedAnswers } from './SavedAnswers';

// What the list does when answers are saved elsewhere or cross. The api is played here; the page
// against the real one is in e2e/tests/profile.spec.ts.

const at = '2026-12-10T08:00:00.000Z';
let stored: Map<string, string>;
/** Holds back the answer to the next PUT until it is called. */
let giveLate: (() => void) | null;
let holdNextSave: boolean;

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  stored = new Map([
    ['Why remote?', 'Quiet'],
    ['Notice period?', 'Two weeks'],
  ]);
  giveLate = null;
  holdNextSave = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      stored.delete(new URL(url, 'http://localhost').searchParams.get('question')!);
      return new Response(null, { status: 204 });
    }
    if (init?.method === 'PUT') {
      const { question, answer } = JSON.parse(init.body as string) as SavedAnswer;
      stored.set(question, answer);
      const saved = json({ question, answer, updatedAt: at });
      if (!holdNextSave) return saved;
      holdNextSave = false;
      return new Promise<Response>((resolve) => (giveLate = () => resolve(saved)));
    }
    return json({
      answers: [...stored].map(([question, answer]) => ({ question, answer, updatedAt: at })),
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
const settled = () => new Promise((r) => setTimeout(r, 20));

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
    stored.set('Pronouns?', 'They');
    comeBack();
    expect(await screen.findByText('Saved from a form')).toBeVisible();
    expect(screen.getByText('Pronouns?')).toBeVisible();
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
    stored.set('Pronouns?', 'They');
    comeBack();
    await screen.findByText('Pronouns?');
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
    await waitFor(() => expect(screen.queryByText('Notice period?')).toBeNull());
    giveLate!();
    const list = screen.getByRole('list');
    expect(await within(list).findByText('Quiet and focus')).toBeVisible();
    await settled();
    expect(screen.queryByText('Notice period?')).toBeNull();
  });
});
