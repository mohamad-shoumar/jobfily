import { MAX_JOB_ANSWERS, MAX_SAVED_ANSWERS } from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import {
  type AnswerSource,
  type KeyedAnswer,
  planSave,
  type StoredAnswer,
} from '../domain/answers.js';
import {
  DeleteSavedAnswer,
  ListJobAnswers,
  ListSavedAnswers,
  SaveAnswersForAllJobs,
  SaveJobAnswers,
} from './answers.js';
import type { JobAnswerStore, SavedAnswerStore } from './ports/answers.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const SAM = 'sam';
const ALEX = 'alex';

/** Both stores over maps, with the rules the real ones use (domain/answers.ts). */
class MemoryAnswers {
  rows = new Map<string, StoredAnswer[]>();
  protected keep(
    owner: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
    source?: AnswerSource | null,
  ) {
    const before = this.rows.get(owner) ?? [];
    const plan = planSave(before, answers, max, at, source);
    const written = new Set(plan.write.map((a) => a.key));
    this.rows.set(owner, [...before.filter((a) => !written.has(a.key)), ...plan.write]);
    return { saved: plan.saved, full: plan.full };
  }
}
class MemorySavedAnswers extends MemoryAnswers implements SavedAnswerStore {
  async list(userId: string) {
    return this.rows.get(userId) ?? [];
  }
  async save(
    userId: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
    source?: AnswerSource | null,
  ) {
    return this.keep(userId, answers, at, max, source);
  }
  async takeBack() {}
  async delete(userId: string, key: string) {
    const before = this.rows.get(userId) ?? [];
    this.rows.set(
      userId,
      before.filter((a) => a.key !== key),
    );
    return this.rows.get(userId)!.length < before.length;
  }
}
class MemoryJobAnswers extends MemoryAnswers implements JobAnswerStore {
  cards = new Set<string>();
  async list(userId: string, jobId: string) {
    return this.rows.get(`${userId}/${jobId}`) ?? [];
  }
  async save(userId: string, jobId: string, answers: KeyedAnswer[], at: Date, max: number) {
    const owner = `${userId}/${jobId}`;
    return this.cards.has(owner) ? this.keep(owner, answers, at, max) : null;
  }
  async takeBack() {}
  async listAll() {
    return [];
  }
  async delete() {
    return false;
  }
}
const many = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ question: `Question ${i + from}`, answer: 'Yes' }));

describe('answers for all jobs', () => {
  let store: MemorySavedAnswers;
  beforeEach(() => {
    store = new MemorySavedAnswers();
  });
  const save = (
    userId: string,
    answers: { question: string; answer: string }[],
    company?: string,
  ) =>
    new SaveAnswersForAllJobs(store, fixedClock(T1)).execute(
      userId,
      answers,
      company === undefined ? null : { jobId: '7', company },
    );

  it('saves the good ones and says which were refused, and why; none is dropped in silence', async () => {
    const result = await save(
      SAM,
      [
        { question: 'Notice period', answer: 'One month' },
        { question: 'Why Example Labs?', answer: 'The product.' },
        { question: '...', answer: 'Yes' },
      ],
      'Example Labs',
    );
    expect(result).toEqual({
      saved: [
        {
          question: 'Notice period',
          answer: 'One month',
          updatedAt: T1,
          source: { jobId: '7', company: 'Example Labs' },
        },
      ],
      refused: [
        { question: 'Why Example Labs?', reason: 'about_company' },
        { question: '...', reason: 'no_question' },
      ],
    });
    expect(await new ListSavedAnswers(store).execute(SAM)).toEqual(result.saved);
    expect(await new ListSavedAnswers(store).execute(ALEX)).toEqual([]);
  });

  it('refuses new questions once the user has as many as may be kept', async () => {
    await save(SAM, many(MAX_SAVED_ANSWERS));
    const result = await save(SAM, [
      { question: 'One more', answer: 'Yes' },
      { question: 'Question 1', answer: 'No' },
    ]);
    expect(result.refused).toEqual([{ question: 'One more', reason: 'too_many' }]);
    expect(result.saved).toMatchObject([{ question: 'Question 1', answer: 'No' }]);
  });

  it('deletes by question, however it is written; a question never saved is not found', async () => {
    await save(SAM, [{ question: 'Notice period?', answer: 'One month' }]);
    const remove = new DeleteSavedAnswer(store);
    expect(await remove.execute(ALEX, 'Notice period?')).toBe('not_found');
    expect(await remove.execute(SAM, 'NOTICE PERIOD *')).toBe('deleted');
    expect(await remove.execute(SAM, 'Notice period?')).toBe('not_found');
    expect(await remove.execute(SAM, '?')).toBe('not_found');
  });
});

describe("one job's answers", () => {
  const store = new MemoryJobAnswers();
  const save = new SaveJobAnswers(store, fixedClock(T1));
  const list = new ListJobAnswers(store);

  it("needs the job's card: without it nothing is saved, and the caller is told", async () => {
    const why = [{ question: 'Why us?', answer: 'The product.' }];
    expect(await save.execute(SAM, '7', why)).toBe('no_application');
    expect(await list.execute(SAM, '7')).toEqual([]);
    store.cards.add(`${SAM}/7`);
    expect(await save.execute(SAM, '7', why)).toEqual({
      saved: [{ ...why[0], updatedAt: T1 }],
      refused: [],
    });
    expect(await list.execute(SAM, '7')).toEqual([{ ...why[0], updatedAt: T1 }]);
    expect(await list.execute(ALEX, '7')).toEqual([]);
  });

  it('a job id that is no id has no card, and no query is made for it', async () => {
    store.cards.add(`${SAM}/7; drop`);
    expect(await save.execute(SAM, '7; drop', many(1))).toBe('no_application');
    expect(await list.execute(SAM, '7; drop')).toEqual([]);
  });

  it('refuses questions over the most one job may keep', async () => {
    store.cards.add(`${SAM}/8`);
    const result = await save.execute(SAM, '8', many(MAX_JOB_ANSWERS + 1));
    expect(result).toMatchObject({
      refused: [{ question: `Question ${MAX_JOB_ANSWERS}`, reason: 'too_many' }],
    });
  });
});
