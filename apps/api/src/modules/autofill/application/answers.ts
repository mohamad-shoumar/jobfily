import { MAX_JOB_ANSWERS, MAX_SAVED_ANSWERS, questionKey } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import {
  type Answer,
  type AnswerJob,
  type AnswerSource,
  judgeAnswers,
  type RefusedAnswer,
  type StoredAnswer,
} from '../domain/answers.js';
import type { JobAnswerStore, SavedAnswerStore, SaveOutcome } from './ports/answers.js';
import type { FillJobs } from './ports/fill-jobs.js';

/**
 * The answers a user agreed to keep for application forms: for all jobs, or for one job only. They
 * come checked against packages/shared AnswerInput. Every use case takes the user id first (data
 * rule 7).
 */

export interface AnswerView extends Answer {
  updatedAt: Date;
  /** Only for an answer for all jobs: the form it was saved from; null when none. */
  source?: AnswerSource | null;
}

/** What was saved, and each answer that was not, with why. */
export interface SaveAnswersResult {
  saved: AnswerView[];
  refused: RefusedAnswer[];
}

const view = ({ question, answer, updatedAt, source }: StoredAnswer): AnswerView => ({
  question,
  answer,
  updatedAt,
  ...(source !== undefined && { source }),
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
 * Keeps answers for every job's form, in one transaction. An answer about one company (the one of
 * the form it came from, `source`, null when none) is refused, never kept: it would fill another
 * company's form. A changed answer comes from `source` from then on; with none it keeps its own.
 */
export class SaveAnswersForAllJobs {
  constructor(
    private readonly store: SavedAnswerStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    given: readonly Answer[],
    source: AnswerSource | null,
  ): Promise<SaveAnswersResult> {
    const companyName = source?.company ?? null;
    const { answers, refused } = judgeAnswers(given, { forAllJobs: { companyName } });
    const now = this.clock.now();
    return result(await this.store.save(userId, answers, now, MAX_SAVED_ANSWERS, source), refused);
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

/** Every answer kept for one job only, each with its job, by company, job and question. */
export class ListAllJobAnswers {
  constructor(private readonly store: Pick<JobAnswerStore, 'listAll'>) {}

  async execute(userId: string): Promise<(AnswerView & { job: AnswerJob })[]> {
    return (await this.store.listAll(userId)).map((a) => ({ ...view(a), job: a.job }));
  }
}

/** Deletes the answer to a question kept for one job, however the question is written. */
export class DeleteJobAnswer {
  constructor(private readonly store: Pick<JobAnswerStore, 'delete'>) {}

  async execute(userId: string, jobId: string, question: string): Promise<'deleted' | 'not_found'> {
    const id = jobIdOf(jobId);
    const key = questionKey(question);
    if (id === null || key === '') return 'not_found';
    return (await this.store.delete(userId, id, key)) ? 'deleted' : 'not_found';
  }
}

/** Where an answer moved from one job's answers to all jobs comes from: that job and its company. */
export class FindAnswerSource {
  constructor(private readonly jobs: Pick<FillJobs, 'company'>) {}

  async execute(jobIdText: string): Promise<AnswerSource | null> {
    const jobId = jobIdOf(jobIdText);
    const company = jobId === null ? null : await this.jobs.company(jobId);
    return jobId !== null && company !== null ? { jobId, company } : null;
  }
}
