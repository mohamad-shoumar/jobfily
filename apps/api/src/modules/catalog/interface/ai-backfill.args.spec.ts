import { describe, expect, it } from 'vitest';
import { parseBackfillArgs } from './ai-backfill.args.js';

describe('the backfill command line', () => {
  it('defaults to the last 30 days with no limit, for real', () => {
    expect(parseBackfillArgs([])).toEqual({ days: 30, limit: null, dryRun: false });
  });

  it('reads --days N, --limit N and --dry-run in any order', () => {
    expect(parseBackfillArgs(['--dry-run', '--limit', '300', '--days', '7'])).toEqual({
      days: 7,
      limit: 300,
      dryRun: true,
    });
    expect(parseBackfillArgs(['--days=90', '--limit=5'])).toEqual({
      days: 90,
      limit: 5,
      dryRun: false,
    });
  });

  it.each([
    ['--days', '0'],
    ['--days', '366'],
    ['--days', 'ten'],
    ['--days'],
    ['--limit', '0'],
    ['--limit', '1.5'],
    ['--limit'],
    ['--hidden'],
  ])('refuses %s %s', (...args) => {
    expect(() => parseBackfillArgs(args.filter((a) => a !== undefined))).toThrow(/usage/);
  });
});
