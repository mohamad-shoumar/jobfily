import type { KnownCategory } from '../../domain/stored-category.js';
import type { SeenQuestion } from '../../domain/question-inventory.js';

/** A question's category as the categorizer set it. */
export interface CategorisedQuestion extends KnownCategory {
  key: string;
}

/** Port: the shared table of form questions and their categories (no user's data). */
export interface QuestionCategoryStore {
  /** Adds the questions not stored yet; returns how many were new. */
  addSeen(questions: readonly SeenQuestion[], at: Date): Promise<number>;
  /** Up to `limit` questions with no category yet, in key order, after `after` when given. */
  toCategorise(after: string | null, limit: number): Promise<SeenQuestion[]>;
  countToCategorise(): Promise<number>;
  /** Sets the category of questions that have none yet. */
  save(results: readonly CategorisedQuestion[], setBy: string, at: Date): Promise<void>;
  /** The category of each key that has one, read against today's list (storedCategory). */
  categoriesOf(keys: readonly string[]): Promise<Map<string, KnownCategory>>;
  /**
   * Up to `limit` questions confidently of one of these categories, with the same subject (null
   * matches no subject): the other wordings a saved answer may meet. Read against today's list.
   */
  sameCategories(
    pairs: readonly { category: string; subject: string | null }[],
    limit: number,
  ): Promise<Map<string, KnownCategory>>;
  counts(): Promise<{ seen: number; categorised: number; confident: number; unknown: number }>;
}
