// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { holdScriptedSubmits, holdSubmitsBut } from './hold';

describe('nothing on the page sends the form while it is filled', () => {
  const sent = vi.fn();
  let form: HTMLFormElement;
  let button: HTMLButtonElement;
  beforeEach(() => {
    sent.mockReset();
    document.body.innerHTML = '<form><button id="next">Next</button></form>';
    form = document.querySelector('form')!;
    button = document.querySelector('button')!;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      sent();
    });
  });

  it('stops every submit but that of the form’s Next button, until it is over', () => {
    const over = new AbortController();
    holdSubmitsBut(() => button, over.signal);
    form.requestSubmit();
    expect(sent).not.toHaveBeenCalled();
    button.click();
    expect(sent).toHaveBeenCalledTimes(1);
    over.abort();
    form.requestSubmit();
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('stops the page’s own scripts from sending it, which tells no listener, and only then', () => {
    const real = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(sent);
    holdScriptedSubmits('data-jobfily-filling');
    // The script is put in a page more than once.
    holdScriptedSubmits('data-jobfily-filling');
    const over = new AbortController();
    holdSubmitsBut(() => button, over.signal);
    form.submit();
    expect(sent).not.toHaveBeenCalled();
    over.abort();
    form.submit();
    expect(sent).toHaveBeenCalledTimes(1);
    real.mockRestore();
  });
});
