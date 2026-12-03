import type { TaggerInput } from '../../domain/tagger/types.js';

export const AI_TAG_QUEUE = 'catalog.ai-tag';

/**
 * One posting for the AI tagger. The posting's text travels in the job, since the catalog keeps no
 * description on a posting row (and pg-boss deletes a finished job after a day, data rule 1).
 */
export interface AiTagJob {
  postingId: string;
  /** The content_hash the text was read at; the worker writes tags only while it still matches. */
  contentHash: string;
  input: TaggerInput;
  /**
   * The posting's date on its board (ISO), for a job the worker attaches it to; null when the board
   * gives none. Missing on jobs queued before it was added, which reads as null.
   */
  postedAt?: string | null;
}

/** The queue key: one waiting job per posting and content. */
export function aiTagKey(job: Pick<AiTagJob, 'postingId' | 'contentHash'>): string {
  return `${job.postingId}:${job.contentHash}`;
}

/** Port: the AI-tag queue. In a catalog transaction, jobs commit with the transaction's writes. */
export interface AiTagQueue {
  /** Queues each job unless the same posting and content already waits. Returns how many were queued. */
  enqueue(jobs: AiTagJob[]): Promise<number>;
  /** Queues the job again, to run at `until` (the cap was reached). */
  defer(job: AiTagJob, until: Date): Promise<void>;
}

/** The queue when the AI tagger is off: nothing is queued. */
export const noAiTagQueue: AiTagQueue = {
  enqueue: async () => 0,
  defer: async () => undefined,
};
