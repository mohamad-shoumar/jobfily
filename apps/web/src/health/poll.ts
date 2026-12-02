export class PollTimeoutError extends Error {
  override name = 'PollTimeoutError';
}

export interface PollOptions {
  intervalMs: number;
  timeoutMs: number;
  /** Injected so tests run without waiting; real timers by default. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Reads until `done(value)` is true and returns that value. Reads once right away, then once per
 * interval; after `timeoutMs` it gives up with a PollTimeoutError. A read that throws stops it.
 */
export async function pollUntil<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  { intervalMs, timeoutMs, sleep = realSleep, now = Date.now }: PollOptions,
): Promise<T> {
  const deadline = now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (now() + intervalMs > deadline) {
      throw new PollTimeoutError(`no answer after ${timeoutMs} ms`);
    }
    await sleep(intervalMs);
  }
}
