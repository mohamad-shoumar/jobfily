// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { newRun } from '../fill/run';
import { Bar, type BarEvents, type View } from './bar';

// Clicking Copy, with a user at it: e2e/tests/extension/.

const shown = () => document.documentElement.querySelector(':scope > div')!.shadowRoot!;
const view = (drafts: boolean): View => ({
  run: { ...newRun('r1', '1', 0), company: 'iwoca', state: 'filled' },
  left: [{ id: 'why', question: 'Why are you looking for a new role?', required: true }],
  drafts,
  typed: [],
  offering: false,
  said: '',
  again: false,
});

describe('the questions left that Claude could draft', () => {
  afterEach(() => document.documentElement.querySelector(':scope > div')?.remove());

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
