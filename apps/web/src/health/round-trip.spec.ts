import type { HealthResponse } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { answerFor, describeAnswer } from './round-trip';

const health = (jobId: string | null): HealthResponse => ({
  status: 'ok',
  database: 'up',
  queueRoundTrip: jobId
    ? { jobId, answeredBy: 'worker', answeredAt: '2026-12-01T10:15:00.000Z' }
    : null,
});

describe('round trip answer', () => {
  it('the answer to an older ping does not count for the ping just sent', () => {
    expect(answerFor(health('older-job'), 'new-job')).toBeNull();
  });

  it('no answer at all is no answer', () => {
    expect(answerFor(health(null), 'new-job')).toBeNull();
  });

  it('the answer for the ping just sent is found', () => {
    expect(answerFor(health('new-job'), 'new-job')?.jobId).toBe('new-job');
  });

  it('is described as answered by the worker, with its time', () => {
    const answer = answerFor(health('j'), 'j')!;
    expect(describeAnswer(answer)).toBe('answered by worker at 2026-12-01T10:15:00.000Z');
  });
});
