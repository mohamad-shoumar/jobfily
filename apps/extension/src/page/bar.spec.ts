// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { newRun } from '../fill/run';
import { Bar, type BarEvents } from './bar';

// The bar in a page with a user at it: e2e/tests/extension/.

afterEach(() => document.documentElement.querySelector(':scope > div')?.remove());

const inside = () => document.documentElement.querySelector(':scope > div')!.shadowRoot!;

it('says an answer was saved, with Undo beside it, and asks nothing before saving', () => {
  const bar = new Bar({} as BarEvents, () => []);
  const run = { ...newRun('r1', '1', 0), state: 'filled' as const };
  bar.show({ run, left: [], saved: { question: 'Notice period' }, said: '', again: false });
  const note = inside().querySelector('.saved')!;
  expect(note.getAttribute('role')).toBe('status');
  expect(note.textContent).toBe('Saved · Undo');
  const undo = note.querySelector('button')!;
  expect(undo.getAttribute('aria-label')).toBe('Undo saving your answer to “Notice period”');
  expect(inside().textContent).not.toMatch(/Save answers|new answers?/);

  bar.show({ run, left: [], saved: null, said: '', again: false });
  expect(inside().querySelector('.saved')).toBeNull();
});
