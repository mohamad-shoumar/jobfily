import type { HealthResponse, QueueRoundTrip } from '@jobfily/shared';

/** The worker's answer to the ping with this job id; an answer to an older ping does not count. */
export function answerFor(health: HealthResponse, jobId: string): QueueRoundTrip | null {
  return health.queueRoundTrip?.jobId === jobId ? health.queueRoundTrip : null;
}

export function describeAnswer(answer: QueueRoundTrip): string {
  return `answered by ${answer.answeredBy} at ${answer.answeredAt}`;
}
