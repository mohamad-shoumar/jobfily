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

/** Whether CSS cuts all of the element away: the usual ways to keep words for screen readers only. */
function cutAway({ clip, clipPath }: CSSStyleDeclaration): boolean {
  const [top = 0, right = 0, bottom = 0, left = 0] = (clip.match(/-?[\d.]+/g) ?? []).map(Number);
  if (clip.startsWith('rect(') && (right - left <= 2 || bottom - top <= 2)) return true;
  return /^(?:inset\(.*\b(?:[5-9]\d|100)(?:\.\d+)?%|(?:circle|ellipse)\(0)/.test(clipPath);
}

/**
 * Whether a person can see and use the element: not see-through, behind the page or off it, cut
 * away, or squeezed into nothing. What has to be scrolled to can be seen. One thing is not looked
 * at: what lies on top, as a cookie notice may lie on the whole form.
 */
export function inSight(element: Element): boolean {
  if (!drawn(element) || element.closest('[aria-hidden="true"]') !== null) return false;
  // A page that is not laid out (a test's) has no sizes to judge by.
  const laidOut = document.documentElement.getBoundingClientRect().width > 0;
  let { left, top, right, bottom } = element.getBoundingClientRect();
  const squeezed = () => laidOut && (right - left <= 2 || bottom - top <= 2);
  if (squeezed()) return false;
  let opacity = 1;
  let position = '';
  for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    opacity *= Number(style.opacity || 1);
    if (opacity < 0.1 || cutAway(style)) return false;
    // What is placed by itself is cut only by what it is placed in.
    const cuts =
      position === 'fixed' ? false : position !== 'absolute' || style.position !== 'static';
    if (at !== element && cuts && style.overflow !== 'visible') {
      const box = at.getBoundingClientRect();
      if (/auto|scroll/.test(style.overflow)) ({ left, top, right, bottom } = box);
      else {
        [left, top] = [Math.max(left, box.left), Math.max(top, box.top)];
        [right, bottom] = [Math.min(right, box.right), Math.min(bottom, box.bottom)];
      }
      if (squeezed()) return false;
    }
    if (/absolute|fixed/.test(style.position)) {
      if (parseFloat(style.left) < -999 || parseFloat(style.top) < -999) return false;
      if (Number(style.zIndex) < 0) return false;
    }
    if (cuts && style.position !== 'static') position = style.position;
  }
  return !laidOut || (right + window.scrollX > 0 && bottom + window.scrollY > 0);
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
