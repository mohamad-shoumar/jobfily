import { describe, expect, it } from 'vitest';
import {
  AVA,
  ON_A_VISA,
  RAVI,
  US_CITIZEN,
  US_RESIDENT,
  fieldOf,
  ask,
  pick,
  text,
  yesNo,
  type Changes,
  planFor,
  short,
  TODAY,
} from './made-up';
import { answerFor } from './index';

/**
 * An option is chosen only when every part of it is so. Each list below joins a part that is true of
 * a made-up applicant to one that is false or that they never said, in every way forms write it.
 */

const US: Changes = { countries: ['US'] };
const RAVI_IN_US: Changes = { ...RAVI, countries: ['US'] };
const CLEARED: Changes = { ...AVA, answers: { ...AVA!.answers, background: { clearance: true } } };
const TRAVELS: Changes = { answers: { work: { travel: 'some', onsite: true } } };

const JOINED: ((first: string, second: string) => string)[] = [
  (first, second) => `${first}, ${second}`,
  (first, second) => `${first} and ${second}`,
  (first, second) => `${first} (${second})`,
  (first, second) => `${first} - ${second}`,
  (first, second) => `${first} – ${second}`,
  (first, second) => `${first}; ${second}`,
  (first, second) => `${first}: ${second}`,
  (first, second) => `${first} & ${second}`,
  (first, second) => `${first} but ${second}`,
  (first, second) => `${first}. ${second}`,
];

const STATUS = 'What is your work authorization status?';
const SPONSOR = 'Do you require visa sponsorship?';
const NEW_VISA = ['I have an H-1B visa', 'I am on OPT', 'I am currently in the US'];
interface Case {
  who: string;
  changes: Changes;
  question: string;
  /** True of them, and chosen when it stands alone. */
  so: string;
  other: string;
  /** False of them, or never said. */
  notSo: string[];
}
const CASES: Case[] = [
  {
    who: 'a Briton who may not work in the US',
    changes: US,
    question: SPONSOR,
    so: 'Yes, I need sponsorship',
    other: 'No',
    notSo: [...NEW_VISA, 'I hold a green card', 'I need it to transfer my visa'],
  },
  {
    who: 'an Indian in Berlin who may not work in the US',
    changes: RAVI_IN_US,
    question: STATUS,
    so: 'Not a US citizen',
    other: 'US citizen',
    notSo: ['green card holder', 'permanent resident', 'visa holder', 'I have an EAD'],
  },
  {
    who: 'a US citizen',
    changes: AVA,
    question: SPONSOR,
    so: 'No, I do not need sponsorship',
    other: 'Yes',
    notSo: ['I have an EAD', 'I have a work permit', 'I am on OPT', 'I am a green card holder'],
  },
  {
    who: 'a US citizen',
    changes: US_CITIZEN,
    question: STATUS,
    so: 'Authorized to work in the US',
    other: 'Require sponsorship',
    notSo: ['green card holder', 'visa holder', 'not a citizen', 'on a visa through my spouse'],
  },
  {
    who: 'someone who did not say how they may work in the US',
    changes: US_RESIDENT,
    question: STATUS,
    so: 'Authorized to work in the US',
    other: 'Require sponsorship',
    notSo: ['US citizen', 'refugee', 'H-1B', 'green card holder'],
  },
  {
    who: 'someone allowed for now',
    changes: ON_A_VISA,
    question: STATUS,
    so: 'Not a US citizen',
    other: 'US citizen',
    notSo: ['authorized for any employer', 'permanent resident', 'no sponsorship needed'],
  },
  {
    who: 'an Indian with a German permit',
    changes: RAVI,
    question: 'Are you authorized to work in Germany?',
    so: 'Yes, I am authorized to work in Germany',
    other: 'No',
    notSo: ['I have the right to work in the EU', 'I can work in any EU country', 'German citizen'],
  },
  {
    who: 'someone who travels some of the time',
    changes: TRAVELS,
    question: 'Are you willing to travel?',
    so: 'Yes',
    other: 'No',
    notSo: ['75%', '100% of the time', 'up to 50%', 'every week', 'internationally'],
  },
  {
    who: 'someone fine with an office',
    changes: TRAVELS,
    question: 'Are you willing to work onsite?',
    so: 'Yes',
    other: 'No',
    notSo: ['5 days a week', 'every day', 'full-time', 'four days', 'in Manchester'],
  },
  {
    who: 'someone who would move',
    changes: AVA,
    question: 'Are you willing to relocate?',
    so: 'Yes',
    other: 'No',
    notSo: ['within 2 weeks', 'at my own expense', 'I live in Chicago', 'with assistance'],
  },
  {
    who: 'someone with a clearance of a level they did not say',
    changes: CLEARED,
    question: 'Do you have a security clearance?',
    so: 'Yes',
    other: 'No',
    notSo: ['Top Secret', 'TS/SCI with polygraph', 'active', 'Secret level'],
  },
  {
    who: 'a Texan',
    changes: AVA,
    question: 'Country of residence',
    so: 'United States',
    other: 'Canada',
    notSo: ['California', 'New York', 'remote, EST only', 'other'],
  },
];

describe('an option with a true part and another', () => {
  it.each(CASES)('$who: "$so" is chosen alone', ({ question, so, other, changes }) => {
    expect(pick(question, [so, other], changes)).toBe(so);
  });

  it.each(CASES)('$who: "$so" is never chosen with more', (one) => {
    const { question, so, other, changes } = one;
    const chosen = one.notSo.flatMap((part) =>
      JOINED.flatMap((join) => [join(so, part), join(part, so)])
        .flatMap((option) => [
          [option, pick(question, [option, other], changes)],
          [option, pick(question, [other, option, 'Other'], changes)],
        ])
        .filter(([option, got]) => got === option),
    );
    expect(chosen).toEqual([]);
  });
});

describe('words that turn a meaning round', () => {
  const MAY = ['authorized', 'authorised', 'eligible', 'able', 'entitled', 'permitted'];
  const TURNED = ['un-', 'un', 'Un-', 'un ', 'in-', 'dis', 'non-', 'not ', 'no longer ', 'never '];
  const PEOPLE = { AVA, US, US_RESIDENT, ON_A_VISA };

  it('who may work is never said to be "un-authorized", and who may not never to be authorized', () => {
    const wrong = MAY.flatMap((word) =>
      TURNED.flatMap((turn) =>
        Object.entries(PEOPLE).flatMap(([who, changes]) => {
          const option = `${turn}${word} to work`;
          const other = 'Requires sponsorship';
          const asked = `Are you ${turn}${word} to work in the US?`;
          const picked = pick(STATUS, [option, other], changes);
          const answer = yesNo(asked, changes);
          const may = who !== 'US';
          return [
            ...(may && picked === option ? [`${who}: ${option}`] : []),
            ...(answer === (may ? 'Yes' : 'No') ? [`${who}: ${asked} ${answer}`] : []),
          ];
        }),
      ),
    );
    expect(wrong).toEqual([]);
  });

  it.each<[string, string[]]>([
    [STATUS, ['US citizen', 'A non-citizen national of the United States', 'None of the above']],
    [STATUS, ['U.S. Citizen', 'Non-citizen U.S. National', 'Lawful Permanent Resident', 'Other']],
    ['Are you a U.S. citizen?', ['U.S. citizen', 'Non-citizen national', 'Other']],
    [STATUS, ['US citizen', 'Non-US citizen / Permanent resident', 'Non-US citizen / Visa']],
    [STATUS, ['US citizen', 'Non-US citizen with green card', 'Non-US citizen with EAD']],
    [STATUS, ['Citizen', 'Non-citizen permanent resident', 'None of the above']],
    [STATUS, ['Citizen', 'Permanent resident', 'Employer-sponsored visa', 'Other']],
    [STATUS, ['Citizen', 'Permanent resident', 'Employer sponsored', 'Other']],
    [STATUS, ['Not a permanent resident', 'Citizen']],
    [STATUS, ['I have sponsorship', 'I do not have sponsorship']],
    [SPONSOR, ['Yes I need sponsorship I have a visa', 'No']],
    [SPONSOR, ['Yes, I need sponsorship/have an H-1B', 'No']],
    [SPONSOR, ['No, I have the right to work', 'Yes, I will need an H-1B']],
    [STATUS, ['I need a Skilled Worker visa', 'I do not need a visa']],
    [SPONSOR, ['Yes, I need sponsorship to transfer my visa', 'No']],
    [SPONSOR, ['Yes, I need sponsorship to renew my visa', 'No']],
    [SPONSOR, ['No sponsorship needed', 'Sponsorship transfer needed']],
  ])('a status the user does not have: "%s" %j', (question, options) => {
    for (const changes of [US, RAVI_IN_US, ON_A_VISA])
      expect(pick(question, options, changes)).toBeNull();
  });

  it('a green card is American, whatever the job’s country', () => {
    for (const countries of [['IN'], ['GB'], ['DE'], ['US', 'CA']])
      expect(yesNo('Do you hold a green card?', { ...US_RESIDENT, countries })).toBeNull();
  });

  it('"any company" is more than the one they work for', () => {
    const asked = 'Do you have the legal right to work in the US at any company?';
    expect(yesNo(asked, ON_A_VISA)).toBeNull();
    expect(yesNo(asked, AVA)).toBe('Yes');
  });

  it('a right in one country is none in the EU', () => {
    for (const options of [
      ['No, I have the right to work in the EU', 'Yes'],
      ['No, I am authorized to work in the EU', 'Yes, I require sponsorship'],
      ['No (I have the right to work in the EU/EEA)', 'Yes'],
      ['No sponsorship required in the EU', 'Sponsorship required in the EU'],
    ])
      expect(pick(SPONSOR, options, RAVI)).toBeNull();
  });
});

describe('places, terms and labels', () => {
  it.each<[string, string[], Changes]>([
    ['Country of residence', ['Germany (Bavaria)', 'United States (California)'], AVA],
    ['Where are you currently based?', ['Germany', 'Texas - Houston, United States'], AVA],
    ['Where are you currently based?', ['Ireland (any)', 'Germany (Munich only)'], RAVI],
    ['What is your notice period?', ['Less than 1 month', 'More than 1 month'], {}],
    ['Are you currently in the UK or willing to relocate?', ['Yes', 'No'], {}],
    ['Would you be relocating for this role?', ['Yes', 'No'], AVA],
    ['Would you be relocating for this role?', ['Yes', 'No'], US],
    ['Are you comfortable with five office days?', ['Yes', 'No'], {}],
    ['Are you willing to work onsite all week?', ['Yes', 'No'], {}],
  ])('left: "%s" %j', (question, options, changes) => {
    expect(pick(question, options, changes)).toBeNull();
  });

  it('one country of two is not both', () => {
    expect(yesNo('Are you based in the US or Canada?', AVA)).toBe('Yes');
    expect(yesNo('Are you based in the US and Canada?', AVA)).toBeNull();
  });

  it('what yes and no mean is for the form to say', () => {
    const asked = 'Do you require sponsorship? (Answer "No" if you need sponsorship)';
    expect(yesNo(asked, US)).toBeNull();
  });

  it('a lone box that says "Please confirm ..." is a statement to sign', () => {
    for (const asked of ['you are over 18', 'you have the right to work in the UK'])
      expect(ask({}, fieldOf(`Please confirm ${asked}`, 'yes_no'))).toBeNull();
  });

  it('a part of a background the user did not give is left', () => {
    const HISPANIC: Changes = { answers: { voluntary: { hispanicOrLatino: 'yes' } } };
    expect(
      pick('Are you Hispanic or Latino?', ['Yes, of Spanish origin', 'No'], HISPANIC),
    ).toBeNull();
    const WHITE: Changes = { answers: { voluntary: { ethnicity: 'white' } } };
    const list = ['White, European', 'White, Middle Eastern', 'Other'];
    expect(pick('What is your ethnicity?', list, WHITE)).toBeNull();
    expect(pick('What is your ethnicity?', ['White (British)', 'Other'], WHITE)).toBeNull();
    expect(pick('What is your ethnicity?', ['White', 'Other'], WHITE)).toBe('White');
  });

  it('a degree that ends this month is not finished yet', () => {
    const degree = { school: 'Example Uni', degree: 'Master of Science', field: 'Maths' };
    const levels = ['Bachelor’s', 'Master’s'];
    const highest = (end: string) =>
      pick('Highest level of education completed', levels, {
        education: [{ ...degree, start: '2025-01', end }],
      });
    expect(highest('2026-12')).toBeNull();
    expect(highest('2026-11')).toBe('Master’s');
  });

  it('a date is not a length of time', () => {
    expect(text('When does your notice start?')).toBeNull();
    expect(text('What is the earliest you could give notice?')).toBeNull();
  });

  it.each([
    ['Name', 'Employer'],
    ['Name', 'Most recent employer'],
    ['City', 'Job 1'],
    ['City', 'Company'],
    ['Phone', 'Employment'],
    ['Website', 'Employer'],
    ['City', 'Desired location'],
    ['City', 'Where would you like to work?'],
    ['Country', 'Preferred work location'],
    ['Location', 'Job preferences'],
    ['Name', 'Sign here'],
    ['Full legal name', 'Arbitration'],
    ['Full legal name', 'Terms and conditions'],
    ['Name', 'Background check authorization'],
    ['Name', 'Attestation'],
    ['Name', 'CC-305'],
    ['City', 'Signed by'],
    ['Name', 'Data protection'],
    ['City', 'Experience 1'],
    ['Phone', 'Company address'],
  ])('"%s" in the section "%s" is not about the user’s own details', (question, section) => {
    expect(text(question, {}, { section })).toBeNull();
  });

  it.each<[string, NonNullable<ReturnType<typeof fieldOf>['meaning']>]>([
    ['Country you want to relocate to', 'country'],
    ['Which countries have you worked in?', 'country'],
    ['City you want to move to', 'city'],
    ['Birthplace', 'city'],
    ['Job location', 'location'],
    ['Which location are you interested in?', 'location'],
    ['Previous company', 'current_company'],
    ['Company you are applying to', 'current_company'],
    ['Referring company', 'current_company'],
    ['Interview location', 'location'],
    ['Countries you have lived in', 'country'],
    ['Where did you grow up?', 'city'],
    ['Second email', 'email'],
    ['Email of your referrer', 'email'],
    ['Referrer name', 'full_name'],
  ])('the label wins over the site’s own name: "%s", %s', (question, meaning) => {
    expect(text(question, {}, { meaning })).toBeNull();
  });
});

describe('an answer kept for all jobs is for questions that are the same everywhere', () => {
  const kept = (question: string, answer: string, options: string[] = []) =>
    ask(
      {
        company: 'Zeta Systems',
        saved: { [question]: answer },
        answers: { citizenships: [], workCountries: [] },
      },
      fieldOf(question, options.length > 0 ? 'choice' : 'text', options),
    );

  it.each([
    'Do you have work rights?',
    'Do you have full working rights?',
    'Are you eligible for employment?',
    'Do you have papers?',
    'Add me to the mailing list',
    'Would you like to be considered for other open positions?',
    'Do you give permission to record?',
    'Are you willing to sign a non-compete?',
    'Did you use AI to write this?',
    'Did you write this yourself?',
    'Did anyone help you?',
    'Do you meet the requirements?',
    'Do you have the required certification?',
    'Do you have experience with the following?',
    'Do you have experience with the tech stack?',
    'Can you work the required hours?',
    'Do you have experience with most of these?',
    'Do you have experience with everything in the description?',
    'Do you have a driving licence and a car?',
    'Tell us about the visa you hold',
    'Does this schedule work for you?',
    'Are you an internal candidate?',
    'Are you an existing customer?',
    'Are you a shareholder?',
    'Do you have any conflicts of interest?',
    'Have you been contacted by a recruiter?',
    'Do you have other offers?',
    // Nothing known is in it, so it is left.
    'Do you quux the frobnicator?',
  ])('"%s" is asked anew', (question) => {
    expect(kept(question, 'Yes', ['Yes', 'No'])).toBeNull();
    expect(kept(question, 'Yes')).toBeNull();
  });

  it.each([
    ...['Job reference number', 'Job ID', 'Requisition number', 'Position', 'Role', 'Job title'],
    ...['Which position are you interested in?', 'Which team would you like to work on?'],
    ...['Campus code', 'Invitation code', 'Recruiter name', 'What are your working rights?'],
    ...['Why are you a good fit?', 'What would you do in your first 90 days?'],
  ])('the text of "%s" is about one job', (question) => {
    expect(kept(question, 'REF-123')).toBeNull();
  });

  it.each([
    ['Earliest start', '3 March 2026'],
    ['Earliest start date', 'March 2026'],
    ['When can you start?', 'January 2026'],
    ['When can you start?', '01/03/2026'],
    ['Earliest start date', '3 March'],
    ['Earliest start date', 'next Monday'],
    ['Earliest start date', '3/1/26'],
    ['When can you start?', 'after the holidays'],
    ['When can you start?', 'as soon as my visa arrives'],
    ['Do you have any planned leave?', 'Yes, 1-14 June 2025'],
  ])('a day that has passed is left: "%s" %s', (question, answer) => {
    const changes: Changes = { answers: { ...AVA!.answers, work: {} }, countries: ['US'] };
    expect(text(question, { ...changes, saved: { [question]: answer } })).toBeNull();
  });

  it.each(['2 weeks', 'Immediately', '4-6 weeks after an offer', '1 February 2027'])(
    'a start that is as true now: "%s"',
    (answer) => {
      const changes: Changes = { answers: { ...AVA!.answers, work: {} }, countries: ['US'] };
      const saved = { 'When can you start?': answer };
      expect(text('When can you start?', { ...changes, saved })).toBe(answer);
    },
  );

  it('a dollar is an American one unless it says so', () => {
    const saved = { 'Expected salary': '$90,000' };
    expect(text('Expected salary', { countries: ['CA'], answers: {}, saved })).toBeNull();
    expect(text('Expected salary', { countries: ['US'], answers: {}, saved })).toBe('$90,000');
  });

  it.each([
    ['Start date', 'Immediately', 'Employer 1'],
    ['Salary', '$90,000', 'Previous employment'],
    ['Website', 'https://sam.example.com', 'Employer'],
    ['Middle name', 'Alex', 'Sign here'],
    ['Skills', 'TypeScript', 'Experience 2'],
  ])('"%s" %s is of an employer, or a signature, in "%s"', (question, answer, section) => {
    const changes: Changes = {
      countries: ['US'],
      answers: { ...AVA!.answers, work: {}, pay: {}, contact: {} },
      saved: { [question]: answer },
    };
    expect(text(question, changes, { section })).toBeNull();
    expect(text(question, changes, { section: 'Application for Employment' })).toBe(answer);
  });

  it('one whose text names the company it was saved at never fills another company’s form', () => {
    const question = 'What are you most proud of?';
    const answer = 'The Zeta Systems plugin I built';
    const plan = planFor({ company: 'Acme Robotics', saved: { [question]: answer } });
    const savedAt = (company: string) => ({
      ...plan,
      savedAnswers: plan.savedAnswers.map((a) => ({ ...a, source: { jobId: '9', company } })),
    });
    const filled = (p: typeof plan) =>
      short(answerFor(fieldOf(question), [], p, TODAY)?.answer) ?? null;
    expect(filled(savedAt('Zeta Systems, Inc.'))).toBeNull();
    // Where it came from is not known, or it names another company: as before.
    expect(filled(plan)).toBe(answer);
    expect(filled(savedAt('Example Labs'))).toBe(answer);
  });

  it.each([
    'Tell us about yourself',
    'What are your hobbies?',
    'What are you most proud of?',
    'Describe a project you enjoyed',
    'What motivates you?',
  ])('"%s" keeps its answer', (question) => {
    expect(kept(question, 'I build robots')).toBe('I build robots');
  });
});
