import {
  type AutofillReport,
  categoryOf,
  MAX_PLAN_CATEGORIES,
  type QuestionCategoryRef,
  questionKey,
  type SaveAnswers,
  type UndoAnswer,
} from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import type { GetAccount } from '../../identity/application/account.js';
import type {
  FillEmptyProfileFacts,
  TakeBackProfileFacts,
} from '../../profile/application/facts.js';
import type { Fact } from '../../profile/domain/facts.js';
import type { GetProfile, ProfileView } from '../../profile/application/profile.js';
import type { GetWorkHistory, WorkHistoryView } from '../../profile/application/work-history.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import { nextRun, type StoredRun } from '../domain/run.js';
import type {
  AnswerView,
  ListJobAnswers,
  ListSavedAnswers,
  SaveAnswersForAllJobs,
  SaveAnswersResult,
  SaveJobAnswers,
} from './answers.js';
import type { JobAnswerStore, SavedAnswerStore } from './ports/answers.js';
import type { QuestionCategoryStore } from './ports/question-categories.js';
import type { FillJob, FillJobs } from './ports/fill-jobs.js';
import type { RunStore } from './ports/runs.js';

/**
 * Filling a job's application form with the extension (ADR 018). Every use case takes the user id
 * first, from the extension's token, and touches only that user's rows (data rule 7).
 */

/** All the extension needs to fill one form. */
export interface FillPlan {
  job: FillJob;
  email: string;
  profile: ProfileView;
  workHistory: WorkHistoryView;
  savedAnswers: AnswerView[];
  jobAnswers: AnswerView[];
  /**
   * The confident wordings of each reuse category (and subject) the user saved an answer for, theirs
   * included: what lets a saved answer meet a wording it was not saved under. From the table alone.
   */
  questionCategories: QuestionCategoryRef[];
}

export class GetFillPlan {
  constructor(
    private readonly jobs: FillJobs,
    private readonly account: Pick<GetAccount, 'execute'>,
    private readonly profile: Pick<GetProfile, 'execute'>,
    private readonly workHistory: Pick<GetWorkHistory, 'execute'>,
    private readonly savedAnswers: Pick<ListSavedAnswers, 'execute'>,
    private readonly jobAnswers: Pick<ListJobAnswers, 'execute'>,
    private readonly categories: Pick<QuestionCategoryStore, 'categoriesOf' | 'sameCategories'>,
  ) {}

  async execute(userId: string, jobIdText: string): Promise<FillPlan | null> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return null;
    const [job, account, profile, workHistory, savedAnswers, jobAnswers] = await Promise.all([
      this.jobs.find(jobId),
      this.account.execute(userId),
      this.profile.execute(userId),
      this.workHistory.execute(userId),
      this.savedAnswers.execute(userId),
      this.jobAnswers.execute(userId, jobId),
    ]);
    if (!job || !account) return null;
    const keys = savedAnswers.map((a) => questionKey(a.question)).filter((key) => key !== '');
    const saved = [...(await this.categories.categoriesOf(keys)).values()].filter(
      (c) => c.confident && categoryOf(c.category)?.reuse === 'reuse',
    );
    const pairs = new Map(saved.map((c) => [`${c.category} ${c.subject ?? ''}`, c]));
    const known = await this.categories.sameCategories([...pairs.values()], MAX_PLAN_CATEGORIES);
    const questionCategories = [...known].map(([key, { category, subject }]) => ({
      key,
      category,
      subject,
    }));
    return {
      job,
      email: account.email,
      profile,
      workHistory,
      savedAnswers,
      jobAnswers,
      questionCategories,
    };
  }
}

/**
 * Why a job has no card, so nothing was kept. hidden: the user hid the job; too_many: the tracker is
 * full.
 */
export type NoCard = 'hidden' | 'too_many' | 'not_found';

/** Puts a job on the tracker (the tracker's SaveApplication). */
export interface CardSaver {
  execute(userId: string, jobId: string): Promise<{ kind: 'saved' | NoCard }>;
}

export type WithCard<T> = { kind: 'done'; value: T } | { kind: NoCard };

/**
 * Runs `write`, which needs the job's card and gives null without one. A job not on the tracker yet
 * is put there and `write` runs again.
 */
async function withCard<T>(
  cards: CardSaver,
  userId: string,
  jobId: string,
  write: () => Promise<T | null>,
): Promise<WithCard<T>> {
  let value = await write();
  if (value === null) {
    const { kind } = await cards.execute(userId, jobId);
    if (kind !== 'saved') return { kind };
    value = await write();
  }
  return value === null ? { kind: 'not_found' } : { kind: 'done', value };
}

/**
 * A fill starts with nothing counted. Only that report puts the job on the tracker: a later one (the
 * form's tab was closed) would bring back a card the user removed in between.
 */
const isFirst = (report: AutofillReport) => report.state === 'filling' && report.total === 0;

/** Keeps how a fill goes, as the extension reports it. */
export class ReportRun {
  constructor(
    private readonly runs: RunStore,
    private readonly cards: CardSaver,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    report: AutofillReport,
  ): Promise<WithCard<StoredRun>> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return { kind: 'not_found' };
    const now = this.clock.now();
    const write = () => this.runs.change(userId, jobId, (before) => nextRun(before, report, now));
    if (isFirst(report)) return withCard(this.cards, userId, jobId, write);
    const value = await write();
    return value ? { kind: 'done', value } : { kind: 'not_found' };
  }
}

export interface SavedFormAnswers {
  forAllJobs: SaveAnswersResult;
  forThisJob: SaveAnswersResult;
  /** The profile's empty fields that a fact filled. */
  profile: Fact[];
}

/**
 * Keeps the answers the user typed on a form, each group where the extension sent it, and fills the
 * profile's empty fields with the facts. An answer about the job's company is refused for all jobs,
 * never moved to this job on its own. The job's own go first, so a hidden job keeps nothing at all.
 */
export class SaveFormAnswers {
  constructor(
    private readonly jobs: Pick<FillJobs, 'company'>,
    private readonly forAllJobs: Pick<SaveAnswersForAllJobs, 'execute'>,
    private readonly forThisJob: Pick<SaveJobAnswers, 'execute'>,
    private readonly cards: CardSaver,
    private readonly facts: Pick<FillEmptyProfileFacts, 'execute'>,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    given: SaveAnswers,
  ): Promise<WithCard<SavedFormAnswers>> {
    const jobId = jobIdOf(jobIdText);
    const company = jobId === null ? null : await this.jobs.company(jobId);
    if (jobId === null || company === null) return { kind: 'not_found' };
    let forThisJob: SaveAnswersResult = { saved: [], refused: [] };
    if (given.forThisJob.length > 0) {
      const kept = await withCard(this.cards, userId, jobId, async () => {
        const result = await this.forThisJob.execute(userId, jobId, given.forThisJob);
        return result === 'no_application' ? null : result;
      });
      if (kept.kind !== 'done') return kept;
      forThisJob = kept.value;
    }
    const source = { jobId, company };
    const forAllJobs = await this.forAllJobs.execute(userId, given.forAllJobs, source);
    const profile = given.profile ? await this.facts.execute(userId, given.profile) : [];
    return { kind: 'done', value: { forAllJobs, forThisJob, profile } };
  }
}

/**
 * Takes back one answer saved on a job's form (packages/shared UndoAnswer): where it still says what
 * was saved, what was there before is put back, or it is removed. For all jobs only where it still
 * comes from this job, so an answer typed on another form since stays. The profile facts that save
 * filled are emptied again while the profile still says them.
 */
export class UndoFormAnswer {
  constructor(
    private readonly jobs: Pick<FillJobs, 'company'>,
    private readonly forAllJobs: Pick<SavedAnswerStore, 'takeBack'>,
    private readonly forThisJob: Pick<JobAnswerStore, 'takeBack'>,
    private readonly facts: Pick<TakeBackProfileFacts, 'execute'>,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    undo: UndoAnswer,
  ): Promise<'done' | 'not_found'> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null || (await this.jobs.company(jobId)) === null) return 'not_found';
    const key = questionKey(undo.question);
    if (key === '') return 'done';
    const at = this.clock.now();
    const { question, answer, before } = undo;
    const back = (text: string) => ({ key, question, answer: text, updatedAt: at });
    const job = before.forThisJob === null ? null : back(before.forThisJob);
    await this.forThisJob.takeBack(userId, jobId, key, answer, job);
    if (before.forAllJobs !== undefined) {
      const was = before.forAllJobs;
      const all = was && { ...back(was.answer), source: await this.sourceOf(was.sourceJobId) };
      await this.forAllJobs.takeBack(userId, key, { answer, sourceJobId: jobId }, all);
    }
    if (undo.profile) await this.facts.execute(userId, undo.profile);
    return 'done';
  }

  private async sourceOf(jobIdText: string | null) {
    const jobId = jobIdText === null ? null : jobIdOf(jobIdText);
    const company = jobId === null ? null : await this.jobs.company(jobId);
    return jobId !== null && company !== null ? { jobId, company } : null;
  }
}
