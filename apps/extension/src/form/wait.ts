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
 * Calls `then` after `ms`, unless the returned function is called first. A hidden tab's timers are
 * late by up to a second, so a short wait there counts its own time, one task after another.
 */
export function after(ms: number, then: () => void): () => void {
  if (!document.hidden || ms >= 1500) {
    const timer = setTimeout(then, ms);
    return () => clearTimeout(timer);
  }
  let stopped = false;
  const end = performance.now() + ms;
  const look = () => {
    if (stopped) return;
    if (performance.now() >= end) then();
    else void turn().then(look);
  };
  void turn().then(look);
  return () => {
    stopped = true;
  };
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
    // Late in a hidden tab, like the page's own timers that it waits for.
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
      endStill();
      endLimit();
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const seen = new MutationObserver(() => {
      endStill();
      endStill = after(quietMs, finish);
    });
    seen.observe(document, { subtree: true, childList: true });
    let endStill = after(quietMs, finish);
    const endLimit = after(ms, finish);
    signal?.addEventListener('abort', finish);
    if (signal?.aborted) finish();
  });
}
