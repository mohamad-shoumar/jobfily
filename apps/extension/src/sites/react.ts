/**
 * Working with pages drawn by React, from a content script and possibly in a hidden tab, where a
 * timer fires once a second at best: so wait for the page itself to change, not for time to pass.
 */

export const text = (element: Element | null | undefined) =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Lets the page handle what was just done to it (React draws between two turns). */
export function turn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Looks at the page now and each time it changes, until `look` finds something. Null when it has not
 * after `ms`, or when `signal` ends the wait.
 */
export function until<T>(
  look: () => T | null,
  ms: number,
  signal?: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve) => {
    const found = look();
    if (found !== null || signal?.aborted) return resolve(found);
    const end = (value: T | null) => {
      changes.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(value);
    };
    const stop = () => end(look());
    const changes = new MutationObserver(() => {
      const value = look();
      if (value !== null) end(value);
    });
    const timer = setTimeout(stop, ms);
    signal?.addEventListener('abort', stop);
    changes.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
}

/** Runs tasks one after the other, in the order they came. */
export function inTurn(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = last.then(task, task);
    last = run.catch(() => undefined);
    return run;
  };
}

type Box = HTMLInputElement | HTMLTextAreaElement;

/**
 * Types into a box. A content script has its own JavaScript world, where `value` is the browser's
 * own setter, so React sees the change. A box of another kind (a date, a number) may refuse the text.
 */
export async function type(box: Box, value: string): Promise<void> {
  box.value = value;
  box.dispatchEvent(new InputEvent('input', { bubbles: true }));
  await turn();
}

/** Tells the page the user has left a box, without ever having moved the focus there. */
export async function leave(box: HTMLElement): Promise<void> {
  box.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  await turn();
}

export async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await turn();
}

/** Hands a PDF to a file input, as a drop on the page would. */
export function giveFile(input: HTMLInputElement, name: string, bytes: Uint8Array): void {
  const files = new DataTransfer();
  files.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }));
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
