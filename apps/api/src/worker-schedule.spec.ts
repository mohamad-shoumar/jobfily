import { describe, expect, it } from 'vitest';
import { DAILY_FETCH_CRON } from './modules/catalog/application/daily-fetch.js';
import { EXPIRED_ROWS_CRON } from './modules/platform/application/delete-expired-rows.js';
import { TITLE_WEIGHTS_CRON } from './modules/shortlist/application/refresh-title-word-weights.js';
import { NO_REPLY_CRON } from './modules/tracker/application/close-no-reply.js';

// The worker's daily jobs (UTC). The daily fetch queues every active board at 02:00 and drains the
// queue for hours; a job that reads what the fetch wrote must start after it, with room to spare.

/** Minutes after 00:00 UTC of a daily cron line ("M H * * *"). */
function minuteOfDay(cron: string): number {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron);
  if (!match) throw new Error(`not a daily cron line: ${cron}`);
  return Number(match[2]) * 60 + Number(match[1]);
}

/** How long after `from` the job at `to` starts, in hours, the next day if need be. */
const hoursAfter = (from: string, to: string) =>
  ((((minuteOfDay(to) - minuteOfDay(from)) % 1440) + 1440) % 1440) / 60;

/**
 * The first load's measured pace (docs/deploy.md): 1.4 s a board in the real worker against a
 * stand-in board host, so about 4.7 hours for 12,000 boards. Real boards answer more slowly.
 */
const BOARDS = 12_000;
const FIRST_LOAD_SECONDS_PER_BOARD = 1.4;
const firstLoadHours = (BOARDS * FIRST_LOAD_SECONDS_PER_BOARD) / 3600;

describe("the worker's daily jobs leave the daily fetch room to finish", () => {
  it('every scheduled job runs once a day', () => {
    for (const cron of [DAILY_FETCH_CRON, TITLE_WEIGHTS_CRON, EXPIRED_ROWS_CRON, NO_REPLY_CRON])
      expect(() => minuteOfDay(cron), cron).not.toThrow();
  });

  it('the daily fetch starts at 02:00 and the title words are weighed at 12:00, 10 hours later', () => {
    expect(DAILY_FETCH_CRON).toBe('0 2 * * *');
    expect(TITLE_WEIGHTS_CRON).toBe('0 12 * * *');
    expect(hoursAfter(DAILY_FETCH_CRON, TITLE_WEIGHTS_CRON)).toBe(10);
  });

  it("weighing the title words waits over twice the first load's measured time for 12,000 boards", () => {
    expect(firstLoadHours).toBeGreaterThan(4.6);
    expect(hoursAfter(DAILY_FETCH_CRON, TITLE_WEIGHTS_CRON)).toBeGreaterThan(2 * firstLoadHours);
  });
});
