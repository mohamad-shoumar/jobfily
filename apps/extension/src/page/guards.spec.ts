// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRun } from '../fill/run';
import { Bar, type BarEvents } from './bar';
import { button } from './dom';

// What keeps the bar and the page it lies on apart. With a user at it: e2e/tests/extension/.

describe('the bar and the page under it', () => {
  afterEach(() => document.documentElement.querySelector(':scope > div')?.remove());

  it('a script of the page cannot click a button of the bar', () => {
    const saved = vi.fn();
    button('Save answers', saved).click();
    expect(saved).not.toHaveBeenCalled();
  });

  it('the page hears no key or click made in the bar', () => {
    const bar = new Bar({} as BarEvents, () => []);
    const view = { left: [], drafts: false, typed: [], offering: false, said: '', again: false };
    bar.show({ ...view, run: newRun('r1', '1', 0) });
    const inside = document.documentElement.querySelector(':scope > div')!.shadowRoot!;
    const heard = vi.fn();
    const kinds = ['keydown', 'keypress', 'keyup', 'click', 'mousedown', 'mouseup', 'submit'];
    const listening = new AbortController();
    for (const kind of kinds) document.addEventListener(kind, heard, { signal: listening.signal });
    for (const kind of kinds)
      inside
        .querySelector('button')!
        .dispatchEvent(new Event(kind, { bubbles: true, composed: true }));
    listening.abort();
    expect(heard).not.toHaveBeenCalled();
  });
});
