import { UNKNOWN_CATEGORY, categoryOf, subjectOf } from '@jobfily/shared';
import type { CategoryAnswer } from './contracts.js';
import type { CategoryLabel } from './labels.js';
import { atLeast, atMost, judge, type Metric, reported } from './score-metric.js';

/** One labelled question and what the categorizer said of it (undefined: no answer). */
export interface CategoryCase {
  label: CategoryLabel;
  answer: CategoryAnswer | undefined;
}

/** The label's category, and one of its subjects when it lists them. */
export function rightCategory(label: CategoryLabel, answer: CategoryAnswer | undefined): boolean {
  if (!answer || answer.category !== label.category) return false;
  if (!label.subjects) return true;
  const said = subjectOf(answer.subject);
  return said !== null && label.subjects.some((s) => subjectOf(s) === said);
}

/** A confident answer is used to fill a form: a wrong one puts a wrong answer in it. */
const usedWrong = (c: CategoryCase) =>
  c.answer?.confident === true && !rightCategory(c.label, c.answer);

const ruleOf = (label: CategoryLabel) =>
  label.category === UNKNOWN_CATEGORY
    ? UNKNOWN_CATEGORY
    : (categoryOf(label.category)?.reuse ?? '?');

/**
 * Eval 8 (docs/evals.md): reworded questions → the right category ≥ 95%, and a wrong match used = 0
 * (an unsure one is asked, never used). Judged over the items the labeller was sure of; the unsure
 * ones, each reuse rule, and how many are used, are reported.
 */
export function scoreCategories(cases: CategoryCase[]): Metric[] {
  const sure = cases.filter((c) => !c.label.unsure);
  const unsure = cases.filter((c) => c.label.unsure);
  const right = (list: CategoryCase[]) =>
    list.filter((c) => rightCategory(c.label, c.answer)).length;
  const byRule = ['profile', 'reuse', 'never', UNKNOWN_CATEGORY].map((rule) => {
    const of = sure.filter((c) => ruleOf(c.label) === rule);
    return reported(`right: ${rule} categories`, right(of), of.length);
  });
  return [
    judge('right category', right(sure), sure.length, atLeast(95)),
    judge(
      'wrong and confident (would be used)',
      sure.filter(usedWrong).length,
      sure.length,
      atMost(0),
    ),
    reported(
      'right and confident (used)',
      sure.filter((c) => c.answer?.confident && rightCategory(c.label, c.answer)).length,
      sure.length,
    ),
    ...byRule,
    reported('unsure labels: right category', right(unsure), unsure.length),
    reported('unsure labels: wrong and confident', unsure.filter(usedWrong).length, unsure.length),
  ];
}
