// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { quiet, turn, until } from './wait';

describe('waiting on a page', () => {
  it('answers at once on a change of the page, without waiting for a timer', async () => {
    // A hidden tab's timers are late; here they never come.
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
    const found = until(() => document.querySelector('#late'), 10_000);
    document.body.innerHTML = '<p id="late"></p>';
    expect(await found).toBe(document.querySelector('#late'));
    vi.useRealTimers();
  });

  it('gives up after its limit, and at once when told to stop', async () => {
    expect(await until(() => null, 20)).toBeNull();
    const stop = new AbortController();
    const waiting = until(() => null, 60_000, stop.signal);
    stop.abort();
    expect(await waiting).toBeNull();
    expect(await until(() => null, 60_000, stop.signal)).toBeNull();
  });

  it('a check that throws ends the wait with its error', async () => {
    await expect(
      until(() => {
        throw new Error('gone');
      }, 1000),
    ).rejects.toThrow('gone');
  });

  it('quiet comes once the page stopped changing, and at its limit when it never does', async () => {
    const start = performance.now();
    const growing = setInterval(() => document.body.append('x'), 10);
    setTimeout(() => clearInterval(growing), 80);
    await quiet(40, 5000);
    expect(performance.now() - start).toBeGreaterThan(100);
    const endless = setInterval(() => document.body.append('x'), 5);
    await quiet(60, 120);
    clearInterval(endless);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('short waits are kept in a hidden tab, whose timers come a second late or more', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
    const start = performance.now();
    await quiet(40, 5000);
    expect(await until(() => null, 60)).toBeNull();
    expect(performance.now() - start).toBeGreaterThanOrEqual(99);
    vi.useRealTimers();
    hidden.mockRestore();
  });

  it('a turn lets the page’s own code run first', async () => {
    let ran = false;
    void Promise.resolve().then(() => (ran = true));
    await turn();
    expect(ran).toBe(true);
  });
});
