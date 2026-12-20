import { isAboutCompany, questionKey } from '@jobfily/shared';
import { unstorableText } from '../../../shared/stored-text.js';

/** An answer as given: the question as the form asks it, and its answer. */
export interface Answer {
  question: string;
  answer: string;
}

/** An answer with its question's key (questionKey of packages/shared): one row per key. */
export interface KeyedAnswer extends Answer {
  key: string;
}

/** The job of the form an answer for all jobs was saved from, and its company as named then. */
export interface AnswerSource {
  jobId: string;
  company: string;
}

/** The job an answer kept for one job belongs to. */
export interface AnswerJob {
  id: string;
  title: string;
  company: string;
}

export interface StoredAnswer extends KeyedAnswer {
  updatedAt: Date;
  /** Only for an answer for all jobs: where it came from; null when from no form. */
  source?: AnswerSource | null;
}

/**
 * Why an answer is not saved: its question holds no letter or digit; it holds text the database
 * cannot keep; it is about one company and was meant for all jobs; or no more may be kept.
 */
export type AnswerRefusal = 'no_question' | 'bad_text' | 'about_company' | 'too_many';

export interface RefusedAnswer {
  question: string;
  reason: AnswerRefusal;
}

function refusalOf(
  { question, answer }: Answer,
  key: string,
  forAllJobs: { companyName: string | null } | undefined,
): AnswerRefusal | null {
  if (unstorableText({ question, answer }, '').length > 0) return 'bad_text';
  if (key === '') return 'no_question';
  if (forAllJobs && isAboutCompany(question, answer, forAllJobs.companyName ?? ''))
    return 'about_company';
  return null;
}

/**
 * The answers that may be saved, each under its key, and the ones refused, each with why. With
 * `forAllJobs`, an answer about one company is refused: it must never fill another company's form.
 * A question given twice keeps its last answer.
 */
export function judgeAnswers(
  given: readonly Answer[],
  { forAllJobs }: { forAllJobs?: { companyName: string | null } } = {},
): { answers: KeyedAnswer[]; refused: RefusedAnswer[] } {
  const byKey = new Map<string, KeyedAnswer>();
  const refused: RefusedAnswer[] = [];
  for (const { question, answer } of given) {
    const key = questionKey(question);
    const reason = refusalOf({ question, answer }, key, forAllJobs);
    if (reason) refused.push({ question, reason });
    else byKey.set(key, { key, question, answer });
  }
  return { answers: [...byKey.values()], refused };
}

/**
 * What saving `answers` at `at` writes, given the ones already kept: new and changed answers only
 * (data rule 3), and no new question past `max`. `saved` is every answer now kept, `full` the new
 * ones left out. An answer changed from `source` comes from there; one changed from nowhere (the
 * web app) keeps where it came from.
 */
export function planSave(
  kept: readonly StoredAnswer[],
  answers: readonly KeyedAnswer[],
  max: number,
  at: Date,
  source?: AnswerSource | null,
): { write: StoredAnswer[]; saved: StoredAnswer[]; full: KeyedAnswer[] } {
  const before = new Map(kept.map((a) => [a.key, a]));
  let room = max - before.size;
  const write: StoredAnswer[] = [];
  const saved: StoredAnswer[] = [];
  const full: KeyedAnswer[] = [];
  for (const answer of answers) {
    const old = before.get(answer.key);
    if (old && old.question === answer.question && old.answer === answer.answer) {
      saved.push(old);
      continue;
    }
    if (!old && room <= 0) {
      full.push(answer);
      continue;
    }
    if (!old) room -= 1;
    const from = source ?? old?.source;
    const next = { ...answer, updatedAt: at, ...(from !== undefined && { source: from }) };
    write.push(next);
    saved.push(next);
  }
  return { write, saved, full };
}
