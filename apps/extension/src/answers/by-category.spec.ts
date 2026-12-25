import type { AutofillPlan, QuestionCategoryRef } from '@jobfily/shared';
import { questionKey } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { answerFor } from './index';
import { TODAY, fieldOf, planFor, short } from './made-up';

// The questions asked are real wordings of the saved forms (__fixtures__/questions.jsonl: quantinuum,
// adjoe, elty, Runway, 1password, Dropbox); the saved answers are Sam's, made up.

const LEAVING = 'What is your reason for leaving your current or most recent 3 employers?';
const SAVED_LEAVING = 'Why are you looking to leave your current job?';
const WHY_LEAVE = 'I want to work on a smaller product team, closer to the people who use it.';

const ref = (question: string, category: string, subject: string | null = null) =>
  ({ key: questionKey(question), category, subject }) satisfies QuestionCategoryRef;

function plan(
  saved: Record<string, string>,
  categories: QuestionCategoryRef[],
  more: Partial<AutofillPlan> = {},
): AutofillPlan {
  return { ...planFor({ saved }), questionCategories: categories, ...more };
}
const answer = (p: AutofillPlan, question: string, kind: 'long_text' | 'text' = 'long_text') =>
  short(answerFor(fieldOf(question, kind), [], p, TODAY)?.answer);

describe('a saved answer meets another wording of its question by their category', () => {
  const leaving = [ref(LEAVING, 'why_leaving'), ref(SAVED_LEAVING, 'why_leaving')];

  it('"why leaving" in other words gets the answer saved for it', () => {
    expect(answer(plan({ [SAVED_LEAVING]: WHY_LEAVE }, leaving), LEAVING)).toBe(WHY_LEAVE);
  });

  it('only when both questions are categorised: a question the table is unsure of is left', () => {
    // An unsure category never reaches the plan.
    expect(answer(plan({ [SAVED_LEAVING]: WHY_LEAVE }, [leaving[1]!]), LEAVING)).toBeNull();
    expect(answer(plan({ [SAVED_LEAVING]: WHY_LEAVE }, [leaving[0]!]), LEAVING)).toBeNull();
  });

  it('never for a category that is about one company: why us, how you heard', () => {
    const whyUs = [
      ref('Why do you want to join Runway?', 'why_company'),
      ref('Why 1Password?', 'why_company'),
    ];
    const p = plan({ 'Why 1Password?': 'I use it every day.' }, whyUs, {
      job: { ...planFor({}).job, company: 'Runway' },
    });
    expect(answer(p, 'Why do you want to join Runway?')).toBeNull();
  });

  it('never an answer that names a company: this one, or the one it was written for', () => {
    const named = 'After four years at Acme Robotics I want a smaller team.';
    expect(answer(plan({ [SAVED_LEAVING]: named }, leaving), LEAVING)).toBeNull();
    const fromAnother = plan({}, leaving, {
      savedAnswers: [
        {
          question: SAVED_LEAVING,
          answer: 'Example Labs builds what I have wanted to build for years.',
          updatedAt: '2026-12-01T00:00:00.000Z',
          source: { jobId: '9', company: 'Example Labs' },
        },
      ],
    });
    expect(answer(fromAnother, LEAVING)).toBeNull();
  });

  it('two different answers saved for one category: neither is chosen', () => {
    const other = 'Why did you leave your last job?';
    const p = plan({ [SAVED_LEAVING]: WHY_LEAVE, [other]: 'The team I joined for was split up.' }, [
      ...leaving,
      ref(other, 'why_leaving'),
    ]);
    expect(answer(p, LEAVING)).toBeNull();
  });

  it('years of one thing never answer years of another', () => {
    const asked = 'Da quanto tempo usi Javascript?';
    const p = plan({ 'Years of experience with Python': '6' }, [
      ref(asked, 'years_experience', 'javascript'),
      ref('Years of experience with Python', 'years_experience', 'python'),
    ]);
    expect(answer(p, asked, 'text')).toBeNull();
    const same = plan({ 'How many years have you used JavaScript?': '6' }, [
      ref(asked, 'years_experience', 'javascript'),
      ref('How many years have you used JavaScript?', 'years_experience', 'javascript'),
    ]);
    expect(answer(same, asked, 'text')).toBe('6');
  });

  it('years saved more than six months ago are not used: they have grown since', () => {
    const asked = 'Da quanto tempo usi Javascript?';
    const savedAs = 'How many years have you used JavaScript?';
    const p = plan(
      {},
      [
        ref(asked, 'years_experience', 'javascript'),
        ref(savedAs, 'years_experience', 'javascript'),
      ],
      {
        savedAnswers: [{ question: savedAs, answer: '6', updatedAt: '2026-05-01T00:00:00.000Z' }],
      },
    );
    expect(answer(p, asked, 'text')).toBeNull();
  });

  it('a category whose wordings want different answers is never filled: a project is not any project', () => {
    const asked = 'Describe one frontend project you handled end-to-end.';
    const savedAs = 'Briefly describe one AI system you built or owned in production.';
    const p = plan({ [savedAs]: 'A retrieval service for support tickets.' }, [
      ref(asked, 'project_story'),
      ref(savedAs, 'project_story'),
    ]);
    expect(answer(p, asked)).toBeNull();
  });

  it('a Yes saved for "do you have experience" never fills a box that asks to describe it', () => {
    const asked = 'Describe your experience with low level/system programming on Linux.';
    const savedAs = 'Do you have experience with Linux systems programming?';
    const p = plan({ [savedAs]: 'Yes' }, [
      ref(asked, 'tool_experience', 'linux systems programming'),
      ref(savedAs, 'tool_experience', 'linux systems programming'),
    ]);
    expect(answer(p, asked)).toBeNull();
  });

  it('a profile category is left to the profile rules', () => {
    const p = plan({ 'Your mobile': '+44 20 7946 0000' }, [
      ref('Your mobile', 'phone'),
      ref('Phone number please', 'phone'),
    ]);
    expect(answer(p, 'Phone number please', 'text')).not.toBe('+44 20 7946 0000');
  });

  it('an exact saved answer is judged by its own rules, never replaced by another wording', () => {
    const p = plan(
      { [LEAVING]: 'Acme Robotics is closing its office here.', [SAVED_LEAVING]: WHY_LEAVE },
      leaving,
    );
    expect(answer(p, LEAVING)).toBeNull();
  });

  // Stripe's form (Greenhouse, board stripe, posting 8289422): the user answered it there, and the
  // answer was kept for all jobs. "industry" keeps it from the rules for any question, but its
  // category's rules hold for its own words too, expiry and all.
  const YEARS =
    'How many years of experience full time, industry do you have as a software engineer? (not counting internships or school work)';
  const YEARS_OPTIONS = [
    'None - I am a new grad.',
    '0 - 1.5 years of experience as a software engineer',
    '1.5 - 5 years of experience as a software engineer',
    '5 - 10 years of experience as a software engineer',
    '10+ years of experience as a software engineer',
  ];
  const chosen = (p: AutofillPlan) =>
    short(answerFor(fieldOf(YEARS, 'choice', YEARS_OPTIONS), YEARS_OPTIONS, p, TODAY)?.answer);

  it('the very wording an answer was saved for gets it, by its category, while it is young enough', () => {
    const years = [ref(YEARS, 'years_experience', 'software engineering')];
    const saved = (updatedAt: string) =>
      plan({}, years, {
        savedAnswers: [{ question: YEARS, answer: YEARS_OPTIONS[2]!, updatedAt }],
      });
    expect(chosen(saved('2026-12-01T00:00:00.000Z'))).toEqual([YEARS_OPTIONS[2]]);
    expect(chosen(saved('2026-05-01T00:00:00.000Z'))).toBeNull();
    // Without a category it stays with the rules for any question, which leave it.
    expect(chosen(plan({ [YEARS]: YEARS_OPTIONS[2]! }, []))).toBeNull();
  });
});
