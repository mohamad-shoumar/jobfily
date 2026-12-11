import { MAX_JOB_ANSWERS, MAX_SAVED_ANSWERS, questionKey } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import {
  type Answer,
  judgeAnswers,
  type RefusedAnswer,
  type StoredAnswer,
} from '../domain/answers.js';
import type { JobAnswerStore, SavedAnswerStore, SaveOutcome } from './ports/answers.js';

/**
 * The answers a user agreed to keep for application forms: for all jobs, or for one job only. They
 * come checked against packages/shared AnswerInput. Every use case takes the user id first (data
 * rule 7).
 */

export interface AnswerView extends Answer {
  updatedAt: Date;
}

/** What was saved, and each answer that was not, with why. */
export interface SaveAnswersResult {
  saved: AnswerView[];
  refused: RefusedAnswer[];
}

const view = ({ question, answer, updatedAt }: StoredAnswer): AnswerView => ({
  question,
  answer,
  updatedAt,
});

const result = ({ saved, full }: SaveOutcome, refused: RefusedAnswer[]): SaveAnswersResult => ({
  saved: saved.map(view),
  refused: [...refused, ...full.map(({ question }) => ({ question, reason: 'too_many' as const }))],
});

/** The answers kept for all jobs, by question. */
export class ListSavedAnswers {
  constructor(private readonly store: SavedAnswerStore) {}

  async execute(userId: string): Promise<AnswerView[]> {
    return (await this.store.list(userId)).map(view);
  }
}

/**
 * Keeps answers for every job's form, in one transaction. An answer about one company (its name, or
 * null when it came from no job) is refused, never kept: it would fill another company's form.
 */
export class SaveAnswersForAllJobs {
  constructor(
    private readonly store: SavedAnswerStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    given: readonly Answer[],
    companyName: string | null,
  ): Promise<SaveAnswersResult> {
    const { answers, refused } = judgeAnswers(given, { forAllJobs: { companyName } });
    return result(
      await this.store.save(userId, answers, this.clock.now(), MAX_SAVED_ANSWERS),
      refused,
    );
  }
}

/** Deletes the answer to a question, however the question is written. */
export class DeleteSavedAnswer {
  constructor(private readonly store: SavedAnswerStore) {}

  async execute(userId: string, question: string): Promise<'deleted' | 'not_found'> {
    const key = questionKey(question);
    return key !== '' && (await this.store.delete(userId, key)) ? 'deleted' : 'not_found';
  }
}

/** The answers kept for one job, by question; none without its card. */
export class ListJobAnswers {
  constructor(private readonly store: JobAnswerStore) {}

  async execute(userId: string, jobId: string): Promise<AnswerView[]> {
    const id = jobIdOf(jobId);
    return id === null ? [] : (await this.store.list(userId, id)).map(view);
  }
}

/**
 * Keeps answers for one job only, in one transaction, with the job's card in the tracker: without a
 * card nothing is saved ('no_application'), so the caller saves the job first.
 */
export class SaveJobAnswers {
  constructor(
    private readonly store: JobAnswerStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobId: string,
    given: readonly Answer[],
  ): Promise<SaveAnswersResult | 'no_application'> {
    const id = jobIdOf(jobId);
    if (id === null) return 'no_application';
    const { answers, refused } = judgeAnswers(given);
    const outcome = await this.store.save(userId, id, answers, this.clock.now(), MAX_JOB_ANSWERS);
    return outcome ? result(outcome, refused) : 'no_application';
  }
}
