import { questionKey } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import { answerOfCategory } from '../domain/reuse-by-category.js';
import type { ListSavedAnswers } from './answers.js';
import type { FillJobs } from './ports/fill-jobs.js';
import type { QuestionCategoryStore } from './ports/question-categories.js';

/** What the categories table says of one question of a form, for the user's assistant. */
export interface QuestionCategoryView {
  category: string;
  /** For a category that may be reused: the user's saved answer to another wording of it. */
  savedAnswer: string | null;
}

/**
 * The confident category of each of a form's questions, by question key, and, for a `reuse`
 * category, the one answer the user saved for it in other words (answerOfCategory). The user's own
 * answers only: the store holds no one's.
 */
export class GetFormCategories {
  constructor(
    private readonly categories: Pick<QuestionCategoryStore, 'categoriesOf'>,
    private readonly savedAnswers: Pick<ListSavedAnswers, 'execute'>,
    private readonly jobs: Pick<FillJobs, 'company'>,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    questions: readonly string[],
  ): Promise<Map<string, QuestionCategoryView>> {
    const views = new Map<string, QuestionCategoryView>();
    const jobId = jobIdOf(jobIdText);
    const keys = questions.map(questionKey).filter((key) => key !== '');
    if (jobId === null || keys.length === 0) return views;
    const [saved, company] = await Promise.all([
      this.savedAnswers.execute(userId),
      this.jobs.company(jobId),
    ]);
    const known = await this.categories.categoriesOf([
      ...keys,
      ...saved.map((a) => questionKey(a.question)),
    ]);
    for (const key of keys) {
      const asked = known.get(key);
      if (!asked?.confident) continue;
      views.set(key, {
        category: asked.category,
        savedAnswer: answerOfCategory(asked, saved, known, company ?? '', this.clock.now()),
      });
    }
    return views;
  }
}
