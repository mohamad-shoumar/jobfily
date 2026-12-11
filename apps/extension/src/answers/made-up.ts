import type { AutofillPlan, ProfileAnswers } from '@jobfily/shared';
import type { Answer, Field } from '../form/types';

/** A made-up applicant and made-up fields, for the tests in this folder. */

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
