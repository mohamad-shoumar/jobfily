import { couldSubmit } from '../../form/safety';
import { drawn, textOf } from './visible';
import { wordsOf } from './text';

/** Where a form stands among its pages, and its buttons. */

const NEXT =
  /^(?:save (?:and |& )?)?(?:next|continue|proceed)\b|^(?:weiter|suivant|siguiente|seguinte|avanti|volgende|dalej|nasta|neste|naeste)\b/;
/** "Continue" alone may also end a form; "next" says there is a page after this one. */
const SAYS_NEXT = /\bnext\b|^(?:suivant|siguiente|seguinte|volgende|nasta|neste|naeste)\b/;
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

/**
 * The button to the next page, or null. A submit button counts only where the page itself says
 * that more pages follow: on a last or only page it would send the application, whatever it says.
 */
export function nextButton(form: Element): HTMLElement | null {
  const buttons = buttonsOf(form);
  const next = buttons.find((button) => {
    const text = says(button);
    return (
      drawn(button) &&
      text.length <= 40 &&
      NEXT.test(text) &&
      !NOT_OURS.test(text) &&
      !couldSubmit(button)
    );
  });
  if (!next) return null;
  const submits =
    (next instanceof HTMLButtonElement || next instanceof HTMLInputElement) &&
    next.type === 'submit';
  const isLast = buttons.some(
    (button) => drawn(button) && couldSubmit(button) && !NOT_OURS.test(says(button)),
  );
  if (isLast) return null;
  const more = morePagesFollow(form);
  return more || (!submits && SAYS_NEXT.test(says(next))) || (!submits && laterSubmit(buttons))
    ? next
    : null;
}

/** A submit button that is there but not drawn yet waits for the last page. */
const laterSubmit = (buttons: HTMLElement[]) =>
  buttons.some((button) => !drawn(button) && couldSubmit(button));

const STEP_OF =
  /\b(?:step|page|schritt|seite|étape|etape|paso|passo|stap|steg|krok)\s*(\d{1,2})\s*(?:of|\/|von|sur|de|di|van|av|z)\s*(\d{1,2})\b/i;

/** Whether the page says which step this is, and that there are more. */
export function morePagesFollow(form: Element): boolean {
  const said = STEP_OF.exec(
    textOf(form.closest('main, [role="main"], [role="dialog"]') ?? document.body),
  );
  if (said) return Number(said[1]) < Number(said[2]);
  const current = [...document.querySelectorAll('[aria-current="step"]')].find(drawn);
  const step = current?.closest('li') ?? current;
  return step?.nextElementSibling != null;
}

/** The button that sends the application: only to notice the user's own click on it. */
export function submitButton(form: Element): HTMLElement | null {
  const around = form.parentElement ?? form;
  const links = [...around.querySelectorAll<HTMLElement>('a')].filter((link) =>
    form.contains(link),
  );
  const all = [...buttonsOf(form), ...links].filter(
    (button) => drawn(button) && !NOT_OURS.test(says(button)),
  );
  const last = form instanceof HTMLFormElement && nextButton(form) === null;
  return (
    all.filter(couldSubmit).at(-1) ??
    (last ? all.filter((button) => button.matches('[type="submit"]')).at(-1) : undefined) ??
    null
  );
}
