import type { AnswerJob, AnswerSource, KeyedAnswer, StoredAnswer } from '../../domain/answers.js';

/** What one save did: every answer now kept, and the new questions left out because it was full. */
export interface SaveOutcome {
  saved: StoredAnswer[];
  full: KeyedAnswer[];
}

/**
 * Port, per user (data rule 7): every method takes the user's id first and touches only their rows.
 * A save writes all its answers together, under one lock, so saves at once never pass `max`.
 */
export interface SavedAnswerStore {
  /** By question, each with where it came from. */
  list(userId: string): Promise<StoredAnswer[]>;
  /** `source`: the form they were typed on; none keeps where a changed answer came from. */
  save(
    userId: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
    source?: AnswerSource | null,
  ): Promise<SaveOutcome>;
  /** Whether there was one to delete. */
  delete(userId: string, key: string): Promise<boolean>;
  /**
   * Takes back the answer to `key` while it still says `taken.answer` and comes from the job
   * `taken.sourceJobId`: puts `back` in its place, or removes it when `back` is null.
   */
  takeBack(
    userId: string,
    key: string,
    taken: { answer: string; sourceJobId: string },
    back: StoredAnswer | null,
  ): Promise<void>;
}

/** The same for the answers of one job, which belong to the job's card in the tracker. */
export interface JobAnswerStore {
  list(userId: string, jobId: string): Promise<StoredAnswer[]>;
  /** Every job's, by company, job and question. */
  listAll(userId: string): Promise<(StoredAnswer & { job: AnswerJob })[]>;
  /** Whether there was one to delete. */
  delete(userId: string, jobId: string, key: string): Promise<boolean>;
  /** Null when the user has no card for the job. */
  save(
    userId: string,
    jobId: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
  ): Promise<SaveOutcome | null>;
  /** The same as for all jobs, for the answer kept for the job. */
  takeBack(
    userId: string,
    jobId: string,
    key: string,
    taken: string,
    back: StoredAnswer | null,
  ): Promise<void>;
}
