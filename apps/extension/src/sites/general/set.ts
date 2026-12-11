/** Setting a box from a script the way the page's own code notices: the value, then its events. */

export function setValue(
  box: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const kind =
    box instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement
      : box instanceof HTMLSelectElement
        ? HTMLSelectElement
        : HTMLInputElement;
  // The browser's own setter: React hangs one of its own on the box and would miss the change.
  Object.getOwnPropertyDescriptor(kind.prototype, 'value')?.set?.call(box, value);
}

export function fire(element: Element, name: string): void {
  const init = { bubbles: true, cancelable: true, composed: true };
  if (name === 'input') element.dispatchEvent(new InputEvent(name, { ...init, cancelable: false }));
  else if (name === 'change') element.dispatchEvent(new Event(name, { bubbles: true }));
  else if (name === 'focusout' || name === 'blur')
    element.dispatchEvent(new FocusEvent(name, { ...init, bubbles: name === 'focusout' }));
  else if (name.startsWith('pointer'))
    element.dispatchEvent(
      new PointerEvent(name, { ...init, pointerType: 'mouse', isPrimary: true }),
    );
  else element.dispatchEvent(new MouseEvent(name, init));
}
