// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { general } from '../general';
import { ask, openPage } from '../open-page';

it('a box the page lets nobody type in is no question', () => {
  openPage('general', 'breezy');
  const questions = () => general.fields().map((field) => field.question);
  const before = questions();
  (ask(general, 'Full Name').element as HTMLInputElement).readOnly = true;
  expect(questions()).toEqual(before.filter((question) => question !== 'Full Name'));
});

it('a drawn checkbox that is a button is pressed, unless it could send the form', async () => {
  const tick = async (says: string) => {
    openPage('general', 'breezy');
    const row = document.createElement('div');
    row.innerHTML = `<label for="remote">Are you open to remote work?</label>
      <button type="button" role="checkbox" aria-label="${says}"><input type="checkbox" id="remote"></button>`;
    ask(general, 'Full Name').element.closest('form')!.append(row);
    const input = row.querySelector('input')!;
    const pressed = vi.fn(() => (input.checked = true));
    // The page listens on the drawn one only, and takes back what is done to the input.
    input.addEventListener('click', (event) => event.preventDefault());
    row.querySelector('button')!.addEventListener('click', (event) => {
      if (event.target !== input) pressed();
    });
    const answer = { kind: 'checked', checked: true } as const;
    await general.fill(ask(general, 'Are you open to remote'), answer, null).catch(() => undefined);
    return pressed.mock.calls.length;
  };
  expect(await tick('Open to remote work')).toBe(1);
  expect(await tick('Submit')).toBe(0);
});
