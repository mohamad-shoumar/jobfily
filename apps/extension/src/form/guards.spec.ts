// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { general } from '../sites/general';
import { addBrowserParts } from '../sites/general/browser-parts';
import { ask, openPage } from '../sites/open-page';
import type { Answers } from './answer';
import { fillPage } from './fill-page';

// What a fill must not do to the user who is at the form while it runs.

beforeAll(addBrowserParts);
beforeEach(() => openPage('general', 'breezy'));

const answers: Answers = {
  needsOptions: () => false,
  rowCounts: () => ({ work: 0, education: 0 }),
  answerFor: ({ question }) =>
    /^(?:Full Name|Email Address)/.test(question)
      ? { answer: { kind: 'text', text: 'Sam Example' }, source: 'profile' }
      : null,
};
const fill = (signal = AbortSignal.timeout(20_000)) =>
  fillPage(general, {} as Parameters<typeof fillPage>[1], null, { signal, now: Date.now, answers });
const box = (words: string) => ask(general, words).element as HTMLInputElement;

it('a question the user went to before its turn is theirs, also while its box is still empty', async () => {
  // Only a real hand makes trusted events, so the listener is told of one directly.
  const listen = vi.spyOn(document, 'addEventListener');
  box('Full Name').addEventListener('change', () => {
    const heard = listen.mock.calls.findLast(([name]) => name === 'pointerdown')![1];
    (heard as (event: object) => void)({ isTrusted: true, target: box('Email Address') });
  });
  const result = await fill();
  listen.mockRestore();
  expect(box('Full Name').value).toBe('Sam Example');
  expect(box('Email Address').value).toBe('');
  expect(result.needsYou.map((need) => need.question)).toContain('Email Address');
});

it('the form can be submitted again at once when the fill is ended, though a step still hangs', async () => {
  const over = new AbortController();
  const form = document.querySelector('form')!;
  const sent = vi.fn((event: Event) => event.preventDefault());
  form.addEventListener('submit', sent);
  const tries: number[] = [];
  const send = () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    tries.push(sent.mock.calls.length);
  };
  box('Full Name').addEventListener('change', () => {
    send();
    over.abort();
    send();
  });
  await fill(over.signal);
  expect(tries).toEqual([0, 1]);
});
