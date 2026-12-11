/**
 * Waiting on a page that may be in a hidden tab, where Chrome runs timers at most once a second:
 * react to the page's own changes, and use a timer only as the limit.
 */

/** Lets the page's own code run: one task, which a hidden tab does not delay. */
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

/**
 * The first answer of `check` that is not null, asked now and after each change of the page; null
 * when `ms` have passed or `signal` aborts.
 */
export function until<T>(
  check: () => T | null,
  ms: number,
  signal?: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve, reject) => {
    let asking = false;
    const finish = (settle: () => void) => {
      seen.disconnect();
      clearInterval(clock);
      clearTimeout(limit);
      signal?.removeEventListener('abort', stop);
      settle();
    };
    const ask = () => {
      try {
        const answer = check();
        if (answer !== null) finish(() => resolve(answer));
      } catch (error) {
        finish(() => reject(error));
      }
    };
    const stop = () => finish(() => resolve(null));
    // Many changes come together: ask once after them.
    const seen = new MutationObserver(() => {
      if (asking) return;
      asking = true;
      void turn().then(() => {
        asking = false;
        ask();
      });
    });
    seen.observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    // A value set by script changes no node.
    const clock = setInterval(ask, 250);
    const limit = setTimeout(stop, ms);
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) stop();
    else ask();
  });
}

/** Waits until nothing was added to or removed from the page for `quietMs`, at most `ms`. */
export function quiet(quietMs: number, ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      seen.disconnect();
      clearTimeout(still);
      clearTimeout(limit);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const seen = new MutationObserver(() => {
      clearTimeout(still);
      still = setTimeout(finish, quietMs);
    });
    seen.observe(document, { subtree: true, childList: true });
    let still = setTimeout(finish, quietMs);
    const limit = setTimeout(finish, ms);
    signal?.addEventListener('abort', finish);
    if (signal?.aborted) finish();
  });
}
