/** Makes an element: its properties, then what is inside. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...inside: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  Object.assign(made, props);
  made.append(
    ...inside.filter((child): child is Node | string => child !== null && child !== false),
  );
  return made;
}

/** A button that reacts to the user only: a script on the page can click one too. */
export function button(text: string, onClick: () => void, look: 'main' | 'plain' = 'plain') {
  const made = el('button', { type: 'button', textContent: text, className: look });
  made.addEventListener('click', (event) => {
    if (event.isTrusted) onClick();
  });
  return made;
}

const nameOf = (item: Element | null) =>
  item && ((item as HTMLElement).dataset.key ?? item.textContent);

/** Draws a part again, and puts the keyboard back on the same control when it was in there. */
export function redraw(part: HTMLElement, draw: () => void): void {
  const root = part.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement;
  const name = part.contains(active) ? nameOf(active) : null;
  draw();
  if (name === null || part.contains(root.activeElement)) return;
  [...part.querySelectorAll<HTMLElement>('button, input')]
    .find((item) => nameOf(item) === name)
    ?.focus({ preventScroll: true });
}
