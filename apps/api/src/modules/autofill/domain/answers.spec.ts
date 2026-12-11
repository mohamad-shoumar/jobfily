import { describe, expect, it } from 'vitest';
import { judgeAnswers, planSave, type StoredAnswer } from './answers.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');

describe('which answers may be saved', () => {
  it('keys each question, and one question asked twice keeps its last answer, in the first place', () => {
    expect(
      judgeAnswers([
        { question: 'Notice period?', answer: 'Two weeks' },
        { question: 'Years of Go', answer: '3' },
        { question: 'Notice period *', answer: 'One month' },
      ]),
    ).toEqual({
      answers: [
        { key: 'notice period', question: 'Notice period *', answer: 'One month' },
        { key: 'years of go', question: 'Years of Go', answer: '3' },
      ],
      refused: [],
    });
  });

  it('refuses a question with no letter or digit, and text the database cannot keep', () => {
    expect(
      judgeAnswers([
        { question: '???', answer: 'Yes' },
        { question: 'Skills', answer: 'Go\u0000' },
        { question: 'Skills\ud800', answer: 'Go' },
      ]),
    ).toEqual({
      answers: [],
      refused: [
        { question: '???', reason: 'no_question' },
        { question: 'Skills', reason: 'bad_text' },
        { question: 'Skills\ud800', reason: 'bad_text' },
      ],
    });
  });

  it('for all jobs, refuses an answer about the company, by its question or by its words', () => {
    const { answers, refused } = judgeAnswers(
      [
        { question: 'Why do you want to work with us?', answer: 'The product.' },
        { question: 'A project you are proud of', answer: 'One like those at Example Labs' },
        { question: 'Do you need a visa to work in the US?', answer: 'Yes' },
      ],
      { forAllJobs: { companyName: 'Example Labs, Inc.' } },
    );
    expect(answers.map((a) => a.question)).toEqual(['Do you need a visa to work in the US?']);
    expect(refused).toEqual([
      { question: 'Why do you want to work with us?', reason: 'about_company' },
      { question: 'A project you are proud of', reason: 'about_company' },
    ]);
  });

  it('for all jobs with no company known, still refuses a question about "us" or this role', () => {
    const judge = (question: string) =>
      judgeAnswers([{ question, answer: 'Text' }], { forAllJobs: { companyName: null } });
    expect(judge('Why this role?').refused).toHaveLength(1);
    expect(judge('Notice period').refused).toHaveLength(0);
  });

  it('for one job, an answer about the company is fine', () => {
    expect(judgeAnswers([{ question: 'Why us?', answer: 'The product.' }]).refused).toEqual([]);
  });
});

describe('what a save writes', () => {
  const stored = (n: number): StoredAnswer[] =>
    Array.from({ length: n }, (_, i) => ({
      key: `q ${i}`,
      question: `Q ${i}`,
      answer: 'old',
      updatedAt: T1,
    }));
  const answer = (i: number, text: string) => ({ key: `q ${i}`, question: `Q ${i}`, answer: text });

  it('writes new and changed answers only; an answer saved again as it was keeps its date', () => {
    const plan = planSave(
      stored(2),
      [answer(0, 'old'), answer(1, 'new'), answer(2, 'new')],
      10,
      T2,
    );
    expect(plan.write.map((a) => a.key)).toEqual(['q 1', 'q 2']);
    expect(plan.saved.map((a) => a.updatedAt)).toEqual([T1, T2, T2]);
    expect(plan.full).toEqual([]);
  });

  it('a question asked in other words of the same key takes the new words', () => {
    const plan = planSave(stored(1), [{ key: 'q 0', question: 'Q 0 ?', answer: 'old' }], 10, T2);
    expect(plan.write).toEqual([{ key: 'q 0', question: 'Q 0 ?', answer: 'old', updatedAt: T2 }]);
  });

  it('when full, refuses new questions and still changes the ones saved', () => {
    const plan = planSave(stored(3), [answer(3, 'new'), answer(0, 'new'), answer(4, 'new')], 4, T2);
    expect(plan.saved.map((a) => a.key)).toEqual(['q 3', 'q 0']);
    expect(plan.full.map((a) => a.key)).toEqual(['q 4']);
  });
});
