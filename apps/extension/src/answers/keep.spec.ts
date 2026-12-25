import type { ProfileAnswers } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import type { Field } from '../form/types';
import { keeping } from './keep';
import { fieldOf, planFor, SAM, TODAY } from './made-up';

// What is kept of an answer the user gave on a form. It is always kept for the job; these say where
// else it goes. The questions are ones real forms ask (Greenhouse, Lever and Ashby, 2026-12-11).

/** Sam, with nothing saved about notice or pay. */
const BLANK: ProfileAnswers = { ...SAM, work: { onsite: true }, pay: {} };
const keep = (
  question: string,
  answer: string,
  { company = 'Acme Robotics', countries = ['GB'], answers = BLANK } = {},
  field: Partial<Field> = {},
) =>
  keeping(
    fieldOf(question, field.kind ?? 'text', field.options ?? [], field),
    answer,
    planFor({ company, countries, answers }),
    TODAY,
  );

describe('an answer is kept for all jobs too only when the question is the same everywhere', () => {
  it.each([
    ['How many years of experience do you have with TypeScript?', '5'],
    ['Tell us about yourself', 'I build robots and teach on weekends.'],
    ['What are you most proud of?', 'A robot arm that sorts parcels.'],
    ['GitHub profile', 'https://github.com/sam-example-0000'],
    ['Highest level of education', 'Master’s degree'],
  ])('"%s" goes to all jobs', (question, answer) => {
    expect(keep(question, answer).forAllJobs).toBe(true);
  });

  it.each([
    // About this job, this company, or what the posting asks.
    ['Why do you want to work here?', 'Your robots.'],
    ['What excites you about this role?', 'Robots.'],
    ['Do you have experience with the tech stack?', 'Yes'],
    ['What is your notice period?', '1 month'],
    ['Are you willing to relocate to Berlin?', 'Yes'],
    // A wording no rule knows: when unsure, this job only.
    ['Do you quux the frobnicator?', 'Yes'],
    ['Anything else?', 'No'],
  ])('"%s" is for this job only', (question, answer) => {
    expect(keep(question, answer).forAllJobs).toBe(false);
  });

  it('"How did you hear about us?" is never for all jobs: each company is found another way', () => {
    for (const question of ['How did you hear about us?', 'How did you hear about this job?'])
      expect(keep(question, 'LinkedIn').forAllJobs).toBe(false);
  });

  it('an answer that names the company is for this job only, whatever was asked', () => {
    const answer = 'The parcel robot I built for Acme Robotics’ trial.';
    expect(keep('What are you most proud of?', answer).forAllJobs).toBe(false);
    expect(keep('Tell us about yourself', 'I love Acme Robotics').forAllJobs).toBe(false);
  });
});

describe('a fact the profile has a field for fills it only when it is empty', () => {
  const NOTICE = 'What is your notice period?';
  const notice = (answer: string, more = {}, field: Partial<Field> = {}) =>
    keep(NOTICE, answer, more, field).profile?.noticePeriod ?? null;

  it.each([
    ['1 month', 'one_month'],
    ['One month', 'one_month'],
    ['4 weeks', 'one_month'],
    ['30 days', 'one_month'],
    ['2 weeks', 'two_weeks'],
    ['1 week', 'one_week'],
    ['2 months', 'two_months'],
    ['3 months', 'three_months_or_more'],
    ['6 months', 'three_months_or_more'],
    ['Immediately', 'now'],
    ['None', 'now'],
  ])('notice "%s" is %s', (answer, period) => {
    expect(notice(answer)).toBe(period);
  });

  it.each(['5 weeks', '1-2 months', 'It depends on the offer', '2 weeks or 1 month', '4'])(
    'notice "%s" says no one period: only the job keeps it',
    (answer) => {
      expect(notice(answer)).toBeNull();
    },
  );

  it('the option chosen of a list, when it is one period only', () => {
    const options = ['Immediately', 'Less than 1 month', '1 month', '2 months', '3 months or more'];
    const field = { kind: 'choice' as const, options };
    expect(notice('1 month', {}, field)).toBe('one_month');
    expect(notice('3 months or more', {}, field)).toBe('three_months_or_more');
    expect(notice('Less than 1 month', {}, field)).toBeNull();
  });

  it('a notice the profile has already is never written over, nor asked for in another way', () => {
    expect(notice('2 weeks', { answers: SAM })).toBeNull();
    expect(keep('When can you start?', '2 weeks').profile).toBeNull();
    expect(keep('Do you have a notice period?', 'Yes').profile).toBeNull();
  });

  const SALARY = 'What are your salary expectations?';
  const pay = (answer: string, more = {}, question = SALARY) =>
    keep(question, answer, more).profile?.pay ?? null;

  it.each([
    ['85000', 'PT', { ask: 85000, currency: 'EUR', period: 'year' }],
    ['€85,000', 'PT', { ask: 85000, currency: 'EUR', period: 'year' }],
    ['85k EUR', 'PT', { ask: 85000, currency: 'EUR', period: 'year' }],
    ['85.000 € brutto pro Jahr', 'DE', { ask: 85000, currency: 'EUR', period: 'year' }],
    ['5000 per month', 'PT', { ask: 5000, currency: 'EUR', period: 'month' }],
    ['$120,000', 'US', { ask: 120000, currency: 'USD', period: 'year' }],
    ['£65,000', 'GB', { ask: 65000, currency: 'GBP', period: 'year' }],
    // A currency the answer names is as clear.
    ['85000 USD', 'PT', { ask: 85000, currency: 'USD', period: 'year' }],
  ])('pay "%s" for a job in %s', (answer, country, wanted) => {
    expect(pay(answer, { countries: [country] })).toEqual(wanted);
  });

  it.each([
    // A range, a sum with no period that may be a month's, or a currency the job does not make clear.
    ['80-90k', ['PT']],
    ['85000 - 95000', ['PT']],
    ['5000', ['PT']],
    ['Negotiable', ['PT']],
    ['$120,000', ['CA']],
    ['85000', ['PT', 'GB']],
  ])('pay "%s" for a job in %s: only the job keeps it', (answer, countries) => {
    expect(pay(answer, { countries })).toBeNull();
  });

  it('a pay the profile has, or the pay they get now, is never written in', () => {
    expect(pay('85000', { countries: ['GB'], answers: SAM })).toBeNull();
    expect(pay('85000', { countries: ['GB'] }, 'What is your current salary?')).toBeNull();
  });
});
