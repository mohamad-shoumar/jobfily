import type { AutofillPlan } from '@jobfily/shared';
import type { Answer, AnswerSource, Field } from './types';

/** The rules that decide the answers, as the engine calls them. */
export interface Answers {
  /**
   * The answer to one question from the user's plan, or null: then it is left for the user.
   * `options` are the question's own, read from the page when the field does not carry them.
   */
  answerFor(
    field: Field,
    options: string[],
    plan: AutofillPlan,
    today: Date,
  ): { answer: Answer; source: AnswerSource } | null;
  /** Whether the field's options must be read from the page first. */
  needsOptions(field: Field): boolean;
  /** How many rows the user has for a form's repeatable lists. */
  rowCounts(plan: AutofillPlan): { work: number; education: number };
}

/**
 * The one place the real rules are plugged in: `export * as answers from '../answers';`. Until then
 * every question is left for the user.
 */
export const answers: Answers = {
  answerFor: () => null,
  needsOptions: () => false,
  rowCounts: () => ({ work: 0, education: 0 }),
};
