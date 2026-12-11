import type { AutofillPlan } from '@jobfily/shared';
import type { Answer, AnswerSource, Field } from '../form/types';

export interface Found {
  answer: Answer;
  source: AnswerSource;
}

/** The answer to a question from what the user told us; null leaves it for the user. */
export function answerFor(
  _field: Field,
  _options: string[],
  _plan: AutofillPlan,
  _today: Date,
): Found | null {
  return null;
}

/** How many rows the user has for a form's repeatable lists. */
export function rowCounts(_plan: AutofillPlan): { work: number; education: number } {
  return { work: 0, education: 0 };
}

/** Whether the field's options must be loaded before answerFor can decide. */
export function needsOptions(_field: Field): boolean {
  return false;
}
