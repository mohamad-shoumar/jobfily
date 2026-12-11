import type { AutofillPlan, ProfileAnswers } from '@jobfily/shared';
import type { Answer, Field } from '../form/types';
import { answerFor } from './index';

/** Made-up applicants and made-up fields, for the tests in this folder. */

export const TODAY = new Date(2026, 11, 11);

export const SAM: ProfileAnswers = {
  home: {
    street: '12 Example Street',
    country: 'GB',
    city: 'London',
    region: 'England',
    postalCode: 'N1 1AA',
    timeZone: 'Europe/London',
  },
  contact: {
    fullName: 'Sam Example',
    phone: '+44 7700 900123',
    linkedin: 'https://www.linkedin.com/in/sam-example-0000',
    github: 'https://github.com/sam-example-0000',
    website: 'https://sam.example.com',
  },
  citizenships: ['GB'],
  workCountries: [
    { country: 'GB', authorized: true, needsSponsorship: false },
    { country: 'US', authorized: false, needsSponsorship: true },
    { country: 'DE', authorized: false, needsSponsorship: true },
  ],
  work: {
    onsite: true,
    relocate: false,
    noticePeriod: 'one_month',
    travel: 'some',
    contractorOk: true,
  },
  background: { clearance: false, adjustments: 'no', over18: true },
  pay: {
    currency: 'GBP',
    period: 'year',
    ask: 65000,
    floor: 55000,
    current: null,
    currentBenefits: null,
  },
  voluntary: {
    gender: 'prefer_not',
    pronouns: 'they/them',
    transgender: 'prefer_not',
    orientation: 'prefer_not',
    ethnicity: 'prefer_not',
    hispanicOrLatino: 'prefer_not',
    disability: 'prefer_not',
    veteran: 'prefer_not',
  },
};

const WORK: AutofillPlan['workHistory']['work'] = [
  {
    company: 'Example Software Ltd',
    title: 'Software Engineer',
    location: 'London, UK',
    start: '2022-03',
    end: null,
    current: true,
    description: 'Built and ran TypeScript and PostgreSQL services for an online bookings product.',
  },
  {
    company: 'Sample Systems',
    title: 'Junior Developer',
    location: 'Leeds, UK',
    start: '2020-07',
    end: '2022-02',
    current: false,
    description: 'Maintained a React web app and its Node.js API.',
  },
];

const EDUCATION: AutofillPlan['workHistory']['education'] = [
  {
    school: 'University of Example',
    degree: 'Bachelor of Science',
    field: 'Computer Science',
    start: '2017-09',
    end: '2020-06',
  },
];

export type Changes = Parameters<typeof planFor>[0];

/** Other applicants, as changes to Sam's plan. */
export const AVA: Changes = {
  countries: ['US'],
  answers: {
    home: { country: 'US', city: 'Austin', region: 'Texas' },
    contact: { fullName: 'Ava Example', phone: '+1 512 555 0100' },
    citizenships: ['US'],
    workCountries: [
      { country: 'US', authorized: true, needsSponsorship: false },
      { country: 'DE', authorized: false, needsSponsorship: true },
    ],
    work: { onsite: true, relocate: true, noticePeriod: 'two_weeks', travel: 'often' },
    pay: { currency: 'USD', period: 'year', ask: 150000 },
    voluntary: { gender: 'woman', transgender: 'no', disability: 'no', veteran: 'no' },
  },
};
/** An Indian citizen who lives in Berlin and may work in Germany, and nowhere else. */
export const RAVI: Changes = {
  countries: ['DE'],
  answers: {
    home: { country: 'DE', city: 'Berlin', region: 'Berlin' },
    contact: { fullName: 'Ravi Kumar Example', phone: '+49 30 555 0100' },
    citizenships: ['IN'],
    workCountries: [
      { country: 'DE', authorized: true, needsSponsorship: false },
      { country: 'US', authorized: false, needsSponsorship: true },
    ],
    work: { onsite: true, relocate: true, noticePeriod: 'three_months_or_more', travel: 'some' },
    background: { over18: true, adjustments: 'no' },
    voluntary: { gender: 'man', ethnicity: 'south_asian', disability: 'yes', veteran: 'yes' },
  },
};
/** An Irish citizen in Dublin who would not move, and prefers not to say. */
export const LEE: Changes = {
  countries: ['IE'],
  answers: {
    home: { country: 'IE', city: 'Dublin', region: 'County Dublin' },
    contact: { fullName: 'Lee Example' },
    citizenships: ['IE'],
    workCountries: [],
    work: { onsite: true, relocate: false, noticePeriod: 'now', travel: 'none' },
    voluntary: {
      ...{ gender: 'prefer_not', transgender: 'prefer_not', ethnicity: 'prefer_not' },
      ...{ disability: 'prefer_not', veteran: 'prefer_not', neurodivergent: 'prefer_not' },
    },
  },
};
/** Allowed to work in the US now, but will need a visa sponsored later. */
export const ON_A_VISA: Changes = {
  countries: ['US'],
  answers: {
    home: { country: 'US', city: 'Boston', region: 'Massachusetts' },
    citizenships: ['IN'],
    workCountries: [{ country: 'US', authorized: true, needsSponsorship: true }],
  },
};
export const US_CITIZEN: Changes = {
  countries: ['US'],
  answers: { citizenships: ['US'], workCountries: [] },
};
/** No citizen, but free to work in the US: on a green card, or another way they did not say. */
export const US_RESIDENT: Changes = {
  countries: ['US'],
  answers: {
    citizenships: ['IN'],
    workCountries: [{ country: 'US', authorized: true, needsSponsorship: false }],
  },
};

/** A plan for Sam; each answer group in `answers` replaces Sam's whole group of that name. */
export function planFor(changes: {
  countries?: string[];
  company?: string;
  answers?: ProfileAnswers;
  work?: AutofillPlan['workHistory']['work'];
  education?: AutofillPlan['workHistory']['education'];
  saved?: Record<string, string>;
  job?: Record<string, string>;
}): AutofillPlan {
  const kept = (answers: Record<string, string> = {}) =>
    Object.entries(answers).map(([question, answer]) => ({
      question,
      answer,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }));
  return {
    job: {
      id: '1',
      title: 'Backend Engineer',
      company: changes.company ?? 'Acme Robotics',
      countries: changes.countries ?? ['GB'],
      status: 'open',
      ats: 'greenhouse',
      boardSlug: 'acme',
      externalId: '1',
      url: 'https://example.com/jobs/1',
    },
    email: 'sam.example@example.com',
    answers: { ...SAM, ...changes.answers },
    workHistory: { work: changes.work ?? WORK, education: changes.education ?? EDUCATION },
    savedAnswers: kept(changes.saved),
    jobAnswers: kept(changes.job),
    resume: { fileName: 'Sam_Example.pdf', sizeBytes: 71000 },
  };
}

/** A user who told us nothing. */
export const NOTHING: AutofillPlan = {
  ...planFor({ countries: ['GB', 'US'], work: [], education: [] }),
  email: '',
  answers: {},
  resume: null,
};

export function fieldOf(
  question: string,
  kind: Field['kind'] = 'text',
  options: string[] = [],
  more: Partial<Field> = {},
): Field {
  return {
    id: 'q',
    question,
    kind,
    required: true,
    options,
    meaning: null,
    row: null,
    section: null,
    userOnly: false,
    // The answers never look at the page.
    element: null as unknown as HTMLElement,
    ...more,
  };
}

/** An answer in short: the text, the options, the date, or whether a box is ticked. */
export function short(answer: Answer | undefined) {
  if (!answer) return null;
  if (answer.kind === 'text') return answer.text;
  if (answer.kind === 'options') return answer.options;
  if (answer.kind === 'date') return { date: answer.date };
  if (answer.kind === 'checked') return { checked: answer.checked };
  return { resume: true };
}

/** What the user gets in a field, in short. */
export const ask = (changes: Changes, field: Field) =>
  short(answerFor(field, field.options, planFor(changes), TODAY)?.answer);
const first = (got: ReturnType<typeof short>) =>
  Array.isArray(got) && got.length === 1 ? got[0] : got;

export const text = (question: string, changes: Changes = {}, more: Partial<Field> = {}) =>
  ask(changes, fieldOf(question, 'text', [], more));
export const yesNo = (question: string, changes: Changes = {}) =>
  first(ask(changes, fieldOf(question, 'yes_no', ['Yes', 'No'])));
export const pick = (question: string, options: string[], changes: Changes = {}) =>
  first(ask(changes, fieldOf(question, 'choice', options)));
