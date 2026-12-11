/** On the page's <html> while Jobfily fills it. */
export const FILLING = 'data-jobfily-filling';

/**
 * While a form is filled and its Next button pressed, a submit counts only when it comes from that
 * button: a page may send its form by itself once it is complete, or from a button that says "Next".
 */
export function holdSubmitsBut(next: () => HTMLElement | null, over: AbortSignal): void {
  document.documentElement.setAttribute(FILLING, '');
  over.addEventListener('abort', () => document.documentElement.removeAttribute(FILLING));
  addEventListener(
    'submit',
    (event) => {
      const { submitter } = event as SubmitEvent;
      if (submitter !== null && submitter === next()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true, signal: over },
  );
}

/**
 * The other half: form.submit() tells no listener, so it must be stopped where it is called. Chrome
 * runs this among the page's own scripts, as text: it can use nothing from outside itself.
 */
export function holdScriptedSubmits(filling: string): void {
  const form = HTMLFormElement.prototype as HTMLFormElement & { jobfilyHolds?: true };
  if (form.jobfilyHolds) return;
  Object.defineProperty(form, 'jobfilyHolds', { value: true });
  const submit = form.submit;
  form.submit = function (this: HTMLFormElement) {
    if (!document.documentElement.hasAttribute(filling)) submit.call(this);
  };
}
