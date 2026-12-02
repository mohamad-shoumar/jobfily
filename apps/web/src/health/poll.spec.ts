import { describe, expect, it } from 'vitest';
import { pollUntil, PollTimeoutError } from './poll';

/** A clock that moves only when the poller sleeps, so the tests never wait for real. */
function fakeTime() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
    sleeps,
  };
}

describe('pollUntil', () => {
  it('keeps reading until the value is done, returns that value and reads no more', async () => {
    const values = ['queued', 'queued', 'answered', 'later'];
    let reads = 0;
    const time = fakeTime();
    const result = await pollUntil(
      async () => values[reads++]!,
      (v) => v === 'answered',
      { intervalMs: 500, timeoutMs: 10_000, ...time },
    );
    expect(result).toBe('answered');
    expect(reads).toBe(3);
  });

  it('waits the interval between reads, not before the first one', async () => {
    let reads = 0;
    const time = fakeTime();
    await pollUntil(
      async () => ++reads,
      (n) => n === 3,
      { intervalMs: 500, timeoutMs: 10_000, ...time },
    );
    expect(time.sleeps).toEqual([500, 500]);
  });

  it('gives up with a timeout error when the value is never done', async () => {
    const time = fakeTime();
    let reads = 0;
    await expect(
      pollUntil(
        async () => ++reads,
        () => false,
        { intervalMs: 1_000, timeoutMs: 5_000, ...time },
      ),
    ).rejects.toBeInstanceOf(PollTimeoutError);
    // Reads at 0, 1, 2, 3, 4 and 5 seconds, then stops.
    expect(reads).toBe(6);
  });

  it('a failed read stops polling with that error', async () => {
    const time = fakeTime();
    await expect(
      pollUntil(
        async () => {
          throw new Error('api down');
        },
        () => true,
        { intervalMs: 500, timeoutMs: 5_000, ...time },
      ),
    ).rejects.toThrow('api down');
  });
});
