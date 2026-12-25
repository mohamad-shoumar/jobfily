import { categoryOf, isAboutCompany, questionKey, sameSubject } from '@jobfily/shared';
import type { KnownCategory } from './stored-category.js';

const MONTH_MS = 30.44 * 24 * 60 * 60 * 1000;

interface KeptAnswer {
  question: string;
  answer: string;
  updatedAt: Date;
  source?: { company: string } | null;
}

/**
 * The answer the user saved for all jobs that answers a question of category `asked` in other words:
 * only for a confident `reuse` category, from saved questions confidently of the same category and
 * subject (`known`, by question key), younger than the category's expiry, and only when that is one
 * answer text naming neither `company` nor the company it was saved at. Null otherwise: never a guess.
 * The extension applies the same rule at fill time (apps/extension/src/answers/saved.ts).
 */
export function answerOfCategory(
  asked: KnownCategory,
  saved: readonly KeptAnswer[],
  known: ReadonlyMap<string, KnownCategory>,
  company: string,
  today: Date,
): string | null {
  const category = categoryOf(asked.category);
  if (!asked.confident || category?.reuse !== 'reuse') return null;
  const oldest = category.expiresAfterMonths
    ? today.getTime() - category.expiresAfterMonths * MONTH_MS
    : -Infinity;
  const same = saved.filter((answer) => {
    const of = known.get(questionKey(answer.question));
    return (
      of?.confident === true &&
      of.category === asked.category &&
      sameSubject(of.subject, asked.subject) &&
      answer.updatedAt.getTime() >= oldest
    );
  });
  const texts = new Set(same.map((a) => a.answer.trim()));
  if (texts.size !== 1) return null;
  const kept = same[0]!;
  if (isAboutCompany('', kept.answer, company)) return null;
  if (kept.source && isAboutCompany('', kept.answer, kept.source.company)) return null;
  return kept.answer;
}
