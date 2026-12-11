import type { Field, Site } from './types';

/** Marks the questions left for the user, and takes each mark away once the question is answered. */

export const LEFT = 'jobfily-left';
export const LEFT_REQUIRED = 'jobfily-left-required';
const STYLE_ID = 'jobfily-style';
const CSS = `.${LEFT} { outline: 2px dashed #b7791f !important; outline-offset: 4px !important; }
.${LEFT_REQUIRED} { outline: 3px solid #c2410c !important; }`;

let stopWatching: (() => void) | null = null;

/** Removes every mark and the style, as if they had never been there. */
export function clearHighlights(page: Document): void {
  stopWatching?.();
  stopWatching = null;
  page.getElementById(STYLE_ID)?.remove();
  for (const element of page.querySelectorAll(`.${LEFT}`)) unmark(element);
}

function unmark(element: Element): void {
  element.classList.remove(LEFT, LEFT_REQUIRED);
  if (element.classList.length === 0) element.removeAttribute('class');
}

/** Marks `left`, in place of any earlier marks. */
export function highlight(page: Document, site: Site, left: Field[]): void {
  clearHighlights(page);
  if (left.length === 0) return;
  const style = page.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  page.head.append(style);
  // What each field showed when it was left: one that was filled wrong holds something already.
  const waiting = new Map(left.map((field) => [field.id, site.read(field).join('\n')]));
  for (const field of left) {
    field.element.classList.add(LEFT);
    if (field.required) field.element.classList.add(LEFT_REQUIRED);
  }

  const look = () => {
    const now = new Map(site.fields().map((field) => [field.id, field]));
    for (const field of left) {
      if (!waiting.has(field.id)) continue;
      const current = now.get(field.id) ?? field;
      const shown = site.read(current).join('\n');
      if (shown === '' || shown === waiting.get(field.id)) continue;
      waiting.delete(field.id);
      unmark(field.element);
      unmark(current.element);
    }
    if (waiting.size === 0) clearHighlights(page);
  };
  // After the page has handled the event itself; a list's own click may take it a moment.
  let due: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(due);
    due = setTimeout(look, 100);
  };
  const events = ['input', 'change', 'click', 'focusout'];
  for (const event of events) page.addEventListener(event, later, { capture: true });
  stopWatching = () => {
    clearTimeout(due);
    for (const event of events) page.removeEventListener(event, later, { capture: true });
  };
}
