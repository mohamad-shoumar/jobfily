import { describe, expect, it } from 'vitest';
import type { AiBackfillReport } from '../application/ai-backfill.js';
import { describeEnding, exitStatus } from './ai-backfill.report.js';

const report = (over: Partial<AiBackfillReport>): AiBackfillReport => ({
  stop: 'done',
  reason: null,
  read: 12,
  failed: 0,
  verdictsChanged: 0,
  spentUsd: 0.01,
  boardsFailed: 0,
  ...over,
});

describe('how a backfill says it ended', () => {
  it('done, only when every posting was read', () => {
    expect(describeEnding(report({}))).toBe('done: no posting in this range is left to read');
    const left = describeEnding(report({ failed: 3, boardsFailed: 1 }));
    expect(left).not.toContain('done');
    expect(left).toContain('1 board could not be fetched');
    expect(left).toContain('3 calls failed');
    expect(left).toContain('run it again');
    expect(describeEnding(report({ failed: 1 }))).toContain('1 call failed');
    expect(describeEnding(report({ boardsFailed: 2 }))).toContain('2 boards could not be fetched');
  });

  it('the exit status is 1 when it read nothing because something failed, or the model is out of reach', () => {
    expect(exitStatus(report({}))).toBe(0);
    expect(exitStatus(report({ read: 0 }))).toBe(0);
    expect(exitStatus(report({ read: 0, boardsFailed: 1 }))).toBe(1);
    expect(exitStatus(report({ read: 0, failed: 2 }))).toBe(1);
    expect(exitStatus(report({ read: 1, failed: 2 }))).toBe(0);
    expect(exitStatus(report({ stop: 'cap', read: 0 }))).toBe(0);
    expect(exitStatus(report({ stop: 'unavailable', reason: 'signed out' }))).toBe(1);
    expect(exitStatus(report({ stop: 'failing', reason: 'timeout' }))).toBe(1);
  });
});
