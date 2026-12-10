/**
 * Moves the keyboard's focus to `to` when the element that held it went away or was turned off
 * (a button pressed, then removed or disabled): the browser then leaves it on the page's body,
 * where a screen reader starts over. Focus the user has since moved elsewhere is left alone.
 */
export function focusIfLost(to: HTMLElement | null | undefined): void {
  const at = document.activeElement;
  if (at === null || at === document.body || at.matches(':disabled')) to?.focus();
}
