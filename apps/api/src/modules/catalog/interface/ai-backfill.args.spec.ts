import { describe, expect, it } from 'vitest';
import { parseBackfillArgs } from './ai-backfill.args.js';

describe('the backfill command line', () => {
  it('defaults to the last 30 days, for real', () => {
    expect(parseBackfillArgs([])).toEqual({ days: 30, dryRun: false });
  });

  it('reads --days N and --dry-run in any order', () => {
    expect(parseBackfillArgs(['--dry-run', '--days', '7'])).toEqual({ days: 7, dryRun: true });
    expect(parseBackfillArgs(['--days=90'])).toEqual({ days: 90, dryRun: false });
  });

  it.each([['--days', '0'], ['--days', '366'], ['--days', 'ten'], ['--days'], ['--hidden']])(
    'refuses %s %s',
    (...args) => {
      expect(() => parseBackfillArgs(args.filter((a) => a !== undefined))).toThrow(/usage/);
    },
  );
});
