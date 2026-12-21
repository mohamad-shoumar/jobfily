import { describe, expect, it } from 'vitest';
import { parseCategorizeArgs, parseInventoryArgs } from './question-cli.args.js';

describe('the command lines of question-inventory and categorize-questions', () => {
  it('the inventory reads the saved forms and past fills, and asks the job sites only when told', () => {
    expect(parseInventoryArgs([])).toEqual({ fixtures: true, runs: true, sites: 0, dryRun: false });
    expect(parseInventoryArgs(['--sites', '40', '--no-runs', '--dry-run'])).toEqual({
      fixtures: true,
      runs: false,
      sites: 40,
      dryRun: true,
    });
    expect(parseInventoryArgs(['--sites=5', '--no-fixtures'])).toMatchObject({
      fixtures: false,
      sites: 5,
    });
  });
  it('categorize takes a limit and a dry run', () => {
    expect(parseCategorizeArgs([])).toEqual({ limit: null, dryRun: false });
    expect(parseCategorizeArgs(['--limit', '100', '--dry-run'])).toEqual({
      limit: 100,
      dryRun: true,
    });
  });
  it('refuses what it does not know, with the usage line', () => {
    expect(() => parseInventoryArgs(['--sites'])).toThrow(/usage: question-inventory/);
    expect(() => parseInventoryArgs(['--sites', '-1'])).toThrow(/usage/);
    expect(() => parseInventoryArgs(['--sites', '5001'])).toThrow(/usage/);
    expect(() => parseCategorizeArgs(['--limit', 'all'])).toThrow(/usage: categorize-questions/);
    expect(() => parseCategorizeArgs(['--days', '3'])).toThrow(/usage/);
  });
});
