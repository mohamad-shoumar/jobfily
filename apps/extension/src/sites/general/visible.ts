/** What of a page can be seen. Forms carry boxes that people never see, and those must stay empty. */

/** Whether the element is drawn, whatever its size: hidden tabs included. */
export function drawn(element: Element): boolean {
  if (!element.isConnected) return false;
  if (typeof element.checkVisibility === 'function')
    return element.checkVisibility({ visibilityProperty: true });
  for (let at: Element | null = element; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.display === 'none') return false;
    if (at === element && /hidden|collapse/.test(style.visibility)) return false;
  }
  return true;
}

/** Whether a person can see and use the box itself: not see-through, off the page or squeezed. */
export function inSight(element: Element): boolean {
  if (!drawn(element) || element.closest('[aria-hidden="true"]') !== null) return false;
  for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.opacity === '0') return false;
    if (/absolute|fixed/.test(style.position) && parseFloat(style.left) < -999) return false;
  }
  // A page that is not laid out (a test's) has no sizes to judge by.
  if (document.documentElement.getBoundingClientRect().width === 0) return true;
  const box = element.getBoundingClientRect();
  return box.width > 2 && box.height > 2 && box.right + window.scrollX > 0;
}

/** Elements whose words are not part of what is around them. */
const NOT_TEXT =
  'script, style, noscript, template, svg, input, select, textarea, button, iframe, [role="listbox"], [role="menu"], [role="combobox"], [role="alert"], [aria-live], [contenteditable="true"]';
/** A star or a note for screen readers about the field, not a part of the question. */
const MARK = '[aria-hidden="true"], sup, .required, .asterisk';

/**
 * The words of a node that can be seen, spaced. `marks` also takes what stands beside a question,
 * such as a star that only people who see the page are shown; `without` names elements to leave out.
 */
export function textOf(node: Node, { marks = false, without = '' } = {}): string {
  const skipped = (element: Element) =>
    element.matches(NOT_TEXT) ||
    (without !== '' && element.matches(without)) ||
    (!marks && element.matches(MARK)) ||
    !drawn(element);
  const parts: string[] = [];
  const collect = (at: Node) => {
    if (at.nodeType === Node.TEXT_NODE) parts.push(at.nodeValue ?? '');
    if (!(at instanceof Element) || (at !== node && skipped(at))) return;
    parts.push(' ');
    for (const child of at.childNodes) collect(child);
    parts.push(' ');
  };
  collect(node);
  return parts
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,?!:;)])/g, '$1')
    .trim();
}
