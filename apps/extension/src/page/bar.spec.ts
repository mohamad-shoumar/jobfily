// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { newRun } from '../fill/run';
import { Bar, type BarEvents, type View } from './bar';

// The bar in a page with a user at it, clicking Copy: e2e/tests/extension/.

afterEach(() => document.documentElement.querySelector(':scope > div')?.remove());

const shown = () => document.documentElement.querySelector(':scope > div')!.shadowRoot!;

it('says an answer was saved, with Undo beside it, and asks nothing before saving', () => {
  const bar = new Bar({} as BarEvents, () => []);
  const run = { ...newRun('r1', '1', 0), state: 'filled' as const };
  const base = { run, left: [], drafts: false, said: '', again: false };
  bar.show({ ...base, saved: { question: 'Notice period' } });
  const note = shown().querySelector('.saved')!;
  expect(note.getAttribute('role')).toBe('status');
  expect(note.textContent).toBe('Saved · Undo');
  const undo = note.querySelector('button')!;
  expect(undo.getAttribute('aria-label')).toBe('Undo saving your answer to “Notice period”');
  expect(shown().textContent).not.toMatch(/Save answers|new answers?/);

  bar.show({ ...base, saved: null });
  expect(shown().querySelector('.saved')).toBeNull();
});

const view = (drafts: boolean): View => ({
  run: { ...newRun('r1', '1', 0), company: 'iwoca', state: 'filled' },
  left: [{ id: 'why', question: 'Why are you looking for a new role?', required: true }],
  drafts,
  saved: null,
  said: '',
  again: false,
});

describe('the questions left that Claude could draft', () => {
  it('are offered to the user’s own Claude, with the request to copy', () => {
    new Bar({} as BarEvents, () => []).show(view(true));
    const box = shown().querySelector('[aria-label="Ask Claude"]');
    expect(box?.textContent).toContain('Ask Claude to draft these');
    expect(box?.textContent).toContain("Draft my answers to iwoca's application form in Joblify");
    expect([...box!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Copy']);
  });

  it('are not when none was left', () => {
    new Bar({} as BarEvents, () => []).show(view(false));
    expect(shown().textContent).not.toContain('Ask Claude');
  });
});
