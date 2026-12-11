import { couldSubmit, goesOn } from '../../form/safety';
import { drawn, textOf } from './visible';
import { wordsOf } from './text';

/** A form's buttons: to its next page, and to send it. The extension presses neither. */

const NOT_OURS = /\b(?:with|via|using|linkedin|google|indeed|seek|xing|apple|later|guest)\b/;

const BUTTONS =
  'button, input[type="submit"], input[type="button"], a[role="button"], [role="button"]';

const says = (button: Element) =>
  wordsOf(
    (button instanceof HTMLInputElement ? button.value : textOf(button)) ||
      (button.getAttribute('aria-label') ?? ''),
  );

/** The form's buttons, and those beside it that belong to it. */
function buttonsOf(form: Element): HTMLElement[] {
  const around = form.parentElement ?? form;
  return [...around.querySelectorAll<HTMLElement>(BUTTONS)].filter(
    (button) =>
      form.contains(button) || button.getAttribute('form') === form.id || !button.closest('form'),
  );
}

/** Whether the button can be seen and is for this form, not for "Continue with LinkedIn". */
const ours = (button: HTMLElement) => drawn(button) && !NOT_OURS.test(says(button));

/**
 * The button to the form's next page; null where the form can be sent. An only page may end in
 * "Continue" too, so this says what to tell the user, never that nothing is sent.
 */
export function nextButton(form: Element): HTMLElement | null {
  const buttons = buttonsOf(form).filter(ours);
  if (buttons.some(couldSubmit)) return null;
  return buttons.find(goesOn) ?? null;
}

/** The button that sends the application: only to notice the user's own click on it. */
export function submitButton(form: Element): HTMLElement | null {
  const around = form.parentElement ?? form;
  const links = [...around.querySelectorAll<HTMLElement>('a')].filter((link) =>
    form.contains(link),
  );
  const all = [...buttonsOf(form), ...links].filter(ours);
  const last = form instanceof HTMLFormElement && nextButton(form) === null;
  return (
    all.filter(couldSubmit).at(-1) ??
    (last ? all.filter((button) => button.matches('[type="submit"]')).at(-1) : undefined) ??
    null
  );
}
