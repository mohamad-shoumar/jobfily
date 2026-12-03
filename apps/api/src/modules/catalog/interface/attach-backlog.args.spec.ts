import { describe, expect, it } from 'vitest';
import { parseAttachBacklogArgs } from './attach-backlog.args.js';

describe('the attach-backlog command line', () => {
  it('runs for real by default', () => {
    expect(parseAttachBacklogArgs([])).toEqual({ dryRun: false });
  });

  it('reads --dry-run', () => {
    expect(parseAttachBacklogArgs(['--dry-run'])).toEqual({ dryRun: true });
  });

  it.each([['--days', '7'], ['--hidden'], ['dry-run']])('refuses %s', (...args) => {
    expect(() => parseAttachBacklogArgs(args)).toThrow(/usage/);
  });
});
