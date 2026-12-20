import { describe, expect, it } from 'vitest';
import type { Field, Meaning } from '../form/types';
import { AVA, LEE, RAVI, ask, fieldOf, pick, planFor, text, yesNo, type Changes } from './made-up';

/**
 * Questions and options that look like ones the profile answers, and ask or say something else. The
 * wordings are made up, close to those of real forms; the right to work has its own file.
 */

const DE: Changes = { countries: ['DE'] };
const US: Changes = { countries: ['US'] };
const work = (changes: Changes, answers: NonNullable<Changes['answers']>['work']): Changes => ({
  ...changes,
  answers: { ...changes.answers, work: { ...changes.answers?.work, ...answers } },
});
const about = (voluntary: NonNullable<Changes['answers']>['voluntary']): Changes => ({
  answers: { voluntary },
});
const YES_NO_PREFER = ['Yes', 'No', 'Prefer not to say'];

describe('where the user lives', () => {
  it.each<[string, Changes, string | null]>([
    ['Do you live in a country other than the US?', {}, null],
    ['Do you live in a country bordering Germany?', {}, null],
    ['Are you based in a city outside Ireland?', AVA, null],
    ['Are you based in the same time zone as the United Kingdom?', LEE, null],
    ['Are you based in a time zone close to Germany?', AVA, null],
    ['Are you currently located in Athens, Greece?', {}, 'No'],
    ['Do you live in the US or Canada?', {}, 'No'],
    ['Do you currently live in, or are you willing to relocate to, the US?', {}, null],
    ['Do you currently reside in or are you willing to move to Germany?', AVA, null],
    ['Do you live in Germany or have the right to work in Germany?', {}, null],
    ['Are you currently residing in the US illegally or in another country?', {}, null],
    ['Are you over 18? Do you live in the UK?', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });

  it('the site’s own field, with a label that asks for another place or person', () => {
    const labelled = (question: string, meaning: Meaning) => text(question, {}, { meaning });
    expect(labelled('Which location are you applying for?', 'location')).toBeNull();
    expect(labelled('Which office would you join?', 'city')).toBeNull();
    expect(labelled('Country where you hold citizenship', 'country')).toBeNull();
    expect(labelled('Country of your last employer', 'country')).toBeNull();
    expect(labelled('City where you studied', 'city')).toBeNull();
    expect(labelled('Emergency contact phone', 'phone')).toBeNull();
    expect(labelled('Reference email', 'email')).toBeNull();
    expect(labelled('Manager name', 'full_name')).toBeNull();
    expect(labelled('Mother’s maiden name', 'last_name')).toBeNull();
    expect(labelled('Current company website', 'website')).toBeNull();
    expect(labelled('Phone', 'phone')).toBe('+44 7700 900123');
  });
});

describe('moving, offices and travel', () => {
  const THERE = { ...AVA, countries: ['DE'] };
  it.each<[string, Changes, string | null]>([
    // Capitals say nothing about a name where every word has one.
    ['Are You Willing To Relocate To Berlin At Your Own Expense?', THERE, null],
    ['ARE YOU WILLING TO RELOCATE TO BERLIN WITHIN TWO WEEKS?', THERE, null],
    ['Are You Willing To Relocate To Germany?', THERE, 'Yes'],
    ['Are you willing to relocate to Berlin?', THERE, 'Yes'],
    ['Are you willing to relocate to Berlin for this role?', THERE, 'Yes'],
    // "The right job" is in a country they would work in.
    ['Are you willing to relocate to Lagos?', { ...AVA, countries: ['NG'] }, null],
    ['Are you willing to relocate to Saudi Arabia?', { ...AVA, countries: ['SA'] }, null],
    ['Are you willing to relocate to Lagos, Nigeria?', AVA, null],
    ['Would you have to relocate?', AVA, null],
    ['Would you have to relocate?', { ...LEE, countries: ['US'] }, null],
    ['Will you need to relocate for this role?', AVA, null],
    // Already there.
    ['Are you willing to relocate to Europe?', { ...LEE, countries: ['DE'] }, null],

    // Two or three days is what hybrid means; a promise of five is for the user to make.
    ['Are you able to commit 5 days in the office - we are based in Euston, London?', {}, null],
    ['Are you comfortable working in person 5 days a week in London?', {}, null],
    ['Are you comfortable working in person 4 days a week in London?', {}, null],
    ['Are you comfortable working in the office full time?', {}, null],
    ['Are you willing to come to the office every day?', {}, null],
    ['Are you able to commit to 2 days in our London office?', {}, null],
    ['Are you comfortable working in our London office 3 days a week?', {}, 'Yes'],
    ['Are you happy coming into the office x2 a week in London?', {}, 'Yes'],
    ['Are you willing to work on site 5 days a week?', work({}, { onsite: false }), 'No'],
    // Elsewhere, "yes" reads as if they lived nearby.
    ['Are you able to work from our Warsaw office?', { ...AVA, countries: ['PL'] }, null],
    ['Are you currently able to commute to the office?', THERE, null],
    ['Are you based in Dublin and able to work in the office?', AVA, null],
    ['Are you based in Dublin and able to work in the office?', RAVI, null],
    [
      'Our office is in Manchester. Are you comfortable working from the office three days per week?',
      {},
      null,
    ],
    ['This role is onsite in Belfast. Are you willing to work in person?', LEE, null],
    ['This position requires 5 days on site. Are you comfortable with a hybrid model?', {}, null],
    ['Our office is in London. Are you comfortable working from the office?', {}, 'Yes'],
    // Another town of the same name.
    [
      'Are you happy to work from our Dublin, Ohio office?',
      { ...LEE, countries: ['US', 'IE'] },
      null,
    ],
    ['Are you happy to work from our Dublin, Ireland office?', LEE, 'Yes'],

    ['Are you willing to travel up to 50-75% of the time?', AVA, null],
    ['Are you willing to travel 10-60%?', AVA, null],
    ['Are you willing to travel up to 25-50% of the time?', AVA, 'Yes'],
    ['Are you willing to travel 10-60%?', LEE, 'No'],
    // The way to work every day.
    ['Are you able to travel to work?', LEE, null],
    ['Are you happy to travel to your work?', LEE, null],
    ['Are you able to travel for work?', LEE, 'No'],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });
});

describe('when they can start', () => {
  const VISA_FIRST = "1 month's notice. I would also need visa sponsorship before starting.";
  const AVA_IN_DE = { ...AVA, countries: ['DE'] };
  const NOWHERE = { countries: [] };
  it.each<[string, Changes, string | null]>([
    // Only where no visa has to come first.
    ['When can you start?', {}, '1 month after an offer'],
    ['When can you start?', DE, null],
    ['When can you start?', US, null],
    ['When can you start?', { countries: ['GB', 'US'] }, null],
    ['When can you start?', { countries: ['ES'] }, null],
    ['When can you start?', NOWHERE, null],
    ['When can you start?', RAVI, '3 months or more after an offer'],
    ['How soon can you join?', AVA_IN_DE, null],
    ['In how many days can you join?', { countries: ['IN'] }, null],
    ['In how many days can you join?', {}, '30'],
    ['Frühstmöglicher Start', DE, null],
    ['Frühstmöglicher Start', {}, '1 Monat nach Zusage'],
    ['What is your availability to start? E.g. 4 weeks notice period', { countries: ['NZ'] }, null],
    // Asked with the notice, the start waits for a visa: both are said.
    ['How soon can you join (notice period)?', DE, VISA_FIRST],
    ['Notice period / availability details', DE, VISA_FIRST],
    ['How soon can you join (notice period)?', { countries: ['FR'] }, null],
    // How long the notice is stays the same everywhere.
    ['What is your notice period?', DE, '1 month'],
    ['What is your notice period?', NOWHERE, '1 month'],
    ['How many weeks of notice do you need to give?', AVA_IN_DE, '2'],
    // A notice period is not what they would like best.
    ['Preferred start date', {}, null],
    ['What is your desired start date?', {}, null],
    ['Expected start date', {}, null],
    ['Please provide your target start date', {}, null],
    ['When would you like to start?', {}, null],
    // Interviews, hours, or a job?
    ['Availability', {}, null],
    // They did not say they have resigned.
    ['Are you currently on notice?', AVA, null],
    ['Are you currently on notice?', RAVI, null],
    ['Do you have a notice period?', {}, null],
    ['Is your notice period negotiable?', {}, null],
    // A day in digits is a date nobody gave.
    ['Earliest start date (DD/MM/YYYY)', {}, null],
    ['What is your earliest possible start date? (please use DD/MM/YYYY format)', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(text(question, changes)).toBe(answer);
  });

  it('a date only for the earliest start, never today, a weekend or a holiday', () => {
    const date = (question: string, changes: Changes = {}) =>
      ask(changes, fieldOf(question, 'date'));
    expect(date('Earliest start date')).toEqual({ date: '2027-01-11' });
    expect(date('When can you start?')).toEqual({ date: '2027-01-11' });
    expect(date('Earliest start date', DE)).toBeNull();
    expect(date('When can you start a new role?', US)).toBeNull();
    expect(date('Earliest Start Date?', NOWHERE)).toBeNull();
    expect(date('When is your preferred start date?')).toBeNull();
    expect(date('Start date')).toBeNull();
    expect(date('What is your notice period?')).toBeNull();
    // Today is a Friday.
    expect(date('Earliest start date', LEE)).toEqual({ date: '2026-12-14' });
    // Two weeks from today is Christmas Day.
    expect(date('Earliest start date', AVA)).toEqual({ date: '2026-12-28' });
  });

  it('options about a start follow the same rule, and say nothing else', () => {
    const lengths = ['Immediately', '2 weeks', '1 month', '3 months'];
    expect(pick('Earliest possible start date', lengths)).toBe('1 month');
    expect(pick('Earliest possible start date', lengths, DE)).toBeNull();
    expect(pick('What is your notice period?', lengths, DE)).toBe('1 month');
    const now = work({}, { noticePeriod: 'now' });
    const notice = 'What is your notice period?';
    expect(pick(notice, ['None of the above', '2 weeks'], now)).toBeNull();
    expect(pick(notice, ['Not immediately', '2 weeks'], now)).toBeNull();
    expect(pick(notice, ['Serving notice, available now', '3 months'], now)).toBeNull();
    expect(pick(notice, ['None', '2 weeks'], now)).toBe('None');
    expect(pick(notice, ['No notice period', '2 weeks'], now)).toBe('No notice period');
    expect(pick(notice, ['2 weeks', '1 month to the end of a quarter'])).toBeNull();
    expect(pick('Kündigungsfrist', ['Keine', '2 Wochen', '1 Monat'])).toBe('1 Monat');
    expect(pick('Kündigungsfrist', ['Sofort verfügbar', '1 Monat'], now)).toBe('Sofort verfügbar');
    expect(pick('When can you start?', ['Immediately', 'In 2-5 weeks', 'In 3+ months'])).toBe(
      'In 2-5 weeks',
    );
    expect(pick('Are you currently serving a notice period?', ['Yes, 1 month', 'No'])).toBeNull();
  });
});

describe('pay', () => {
  const question = 'What are your salary expectations?';
  it.each<[string, Changes, string | null]>([
    [question, {}, '65000 GBP per year'],
    // A figure for one country says little in another.
    [question, DE, null],
    [question, US, null],
    [question, { countries: [] }, null],
    [question, { countries: ['GB', 'IE'] }, null],
    ['What are your salary expectations in GBP?', DE, '65000 GBP per year'],
    ['Gehaltsvorstellungen p.a.', DE, null],
    ['What is your pay now?', DE, null],
  ])('"%s" %j %s', (asked, changes, answer) => {
    expect(text(asked, changes)).toBe(answer);
  });

  it.each<[string[], number | null]>([
    [['$100,000 - $140,000', '$140,000 - $160,000'], 1],
    [['I agree with the range $140,000 - $160,000', 'I expect more than $160,000'], null],
    [['$100k - $160k OTE', '$160k+ OTE'], null],
    [['Not 150k', 'More than 160k'], null],
    [['Less than $100,000 per year', 'More than $100,000 per year'], 1],
  ])('bands %j', (options, index) => {
    expect(pick(question, options, AVA)).toBe(index === null ? null : options[index]);
  });
});

describe('years of experience', () => {
  it.each<[string, string | null]>([
    ['How many years of experience do you have, excluding internships?', '6'],
    ['How many years of experience do you have, excluding internships, with Python?', null],
    ['How many years of experience (excluding internships) do you have with Java?', null],
    ['How many years of experience do you have not including internships and contract work?', null],
    ['How many years of experience do you have with Acme Robotics?', null],
    ['How many years of professional experience do you have in Acme Robotics?', null],
    ['How many years of experience do you have in this role?', null],
    ['How many years of experience do you have in this position?', null],
    ['How many years of experience do you have with us?', null],
    ['How many years of experience do you have in IT?', null],
    ['How many years of experience do you have in total?', '6'],
  ])('"%s" %s', (question, answer) => {
    expect(text(question)).toBe(answer);
  });

  it('only of the work they apply for: other jobs and internships are for them to count', () => {
    const question = 'How many years of experience do you have?';
    const [job] = planFor({}).workHistory.work;
    const titled = (title: string) => ({ work: [{ ...job!, title }] });
    expect(text(question, titled('Senior Backend Engineer'))).toBe('4');
    expect(text(question, titled('Baker'))).toBeNull();
    expect(text(question, titled('Civil Engineer'))).toBeNull();
    expect(text(question, titled('Software Engineering Intern'))).toBeNull();
    // Unless it changes nothing: four years with the two months, and without.
    const intern = { ...job!, title: 'Intern', start: '2019-01', end: '2019-02', current: false };
    const bands = ['0-3 years', '4-6 years', '7+ years'];
    expect(text(question, { work: [job!, intern] })).toBe('4');
    expect(pick(question, bands, { work: [job!, intern] })).toBe('4-6 years');
    const long = { ...intern, start: '2015-01', end: '2019-03' };
    expect(text(question, { work: [job!, long] })).toBeNull();
  });

  it('a band says nothing else', () => {
    const question = 'How many years of professional experience do you have?';
    expect(pick(question, ['5+ years with Python', 'Less than 5 years with Python'])).toBeNull();
    expect(pick(question, ['1-4 in management', '5-9 in management'])).toBeNull();
    expect(pick(question, ['Less than 5 years', '5 years or more'])).toBe('5 years or more');
  });
});

describe('education', () => {
  const question = 'What is your highest level of education?';
  const degree = (name: string, end: string | null = '2020-06'): Changes => ({
    education: [{ ...planFor({}).workHistory.education[0]!, degree: name, end }],
  });
  it.each<[string, string[], number | null]>([
    ['BSc', ['Less than a Bachelor’s degree', 'Master’s degree', 'Doctorate'], null],
    ['BSc', ['High school', 'Bachelor’s (in progress)', 'Master’s (in progress)', 'PhD'], null],
    ['MSc', ['High school', 'Bachelor’s (in progress)', 'Master’s (in progress)', 'PhD'], null],
    ['BSc', ['Currently pursuing a Bachelor’s degree', 'Master’s degree', 'PhD'], null],
    ['BSc', ['No bachelor’s degree', 'Not listed'], null],
    ['MSc', ['Some Master’s level coursework', 'PhD'], null],
    ['BSc', ['Less than a bachelor’s', 'Bachelor’s', 'More than a bachelor’s'], 1],
    ['BSc', ['High School Diploma', 'Bachelors or equivalent', 'Masters or equivalent'], 1],
    ['BSc', ['Bachelor’s (in progress)', 'Bachelor’s Degree'], 1],
  ])('%s among %j', (name, options, index) => {
    expect(pick(question, options, degree(name))).toBe(index === null ? null : options[index]);
  });

  it('a degree not finished yet is not one they have', () => {
    expect(text('Degree')).toBe('Bachelor of Science');
    expect(text('Degree', degree('Bachelor of Science', '2028-05'))).toBeNull();
    expect(text('University', degree('Bachelor of Science', '2028-05'))).toBe(
      'University of Example',
    );
  });
});

describe('about the user', () => {
  it('"prefer not to say" answers only questions about the user', () => {
    for (const question of [
      'Do you support gender equality at work?',
      'Do you have experience debugging race conditions?',
      'Is your spouse a veteran?',
      'Are you aware of our gender pay gap report?',
      'Do you support hiring people who are neurodiverse?',
      'Have you built products for users with disabilities?',
      'Do you support trans rights?',
      'Which gender would you prefer to work with?',
    ])
      expect(pick(question, YES_NO_PREFER, LEE)).toBeNull();
    for (const question of [
      'Do you have a disability?',
      'Do you identify as transgender?',
      'Are you a veteran?',
      'Are you neurodivergent?',
    ])
      expect(pick(question, YES_NO_PREFER, LEE)).toBe('Prefer not to say');
  });

  const CIS = ['Cisgender woman', 'Cisgender man', 'Transgender woman', 'Non-binary'];
  it.each<[string, string[], Changes, number | null]>([
    ['What gender do you identify as?', CIS, about({ gender: 'woman', transgender: 'no' }), 0],
    ['What gender do you identify as?', CIS, about({ gender: 'woman', transgender: 'yes' }), null],
    ['What gender do you identify as?', CIS, about({ gender: 'woman' }), null],
    [
      'Gender',
      ['Cis woman', 'Cis man', 'Non-binary', 'Trans'],
      about({ gender: 'woman', transgender: 'yes' }),
      null,
    ],
    ['Gender', ['Woman', 'Man'], about({ gender: 'woman', transgender: 'yes' }), 0],
    // Both are true.
    [
      'Gender',
      ['Female', 'Male', 'Transgender female'],
      about({ gender: 'woman', transgender: 'yes' }),
      null,
    ],
    // A veteran of which country, and still serving?
    ['Are you a member of the armed forces?', ['Yes', 'No'], about({ veteran: 'yes' }), null],
    ['Are you a veteran of the US armed forces?', ['Yes', 'No'], about({ veteran: 'yes' }), null],
    ['Are you a veteran of the US armed forces?', ['Yes', 'No'], about({ veteran: 'no' }), 1],
    ['Are you a veteran of the armed forces?', ['Yes', 'No'], about({ veteran: 'yes' }), 0],
    [
      'Do you have a disability?',
      ['Yes, and I need adjustments', 'No', 'Prefer not to say'],
      about({ disability: 'yes' }),
      null,
    ],
    [
      'Do you have a disability?',
      ['Yes, I have a disability', 'No, I do not have a disability'],
      about({ disability: 'yes' }),
      0,
    ],
    // The list has a closer one.
    ['Ethnicity', ['Asian', 'Indian', 'White'], about({ ethnicity: 'south_asian' }), null],
    ['Ethnicity', ['Asian', 'Black', 'White'], about({ ethnicity: 'south_asian' }), 0],
    // Someone who is exactly 18 is both.
    ['Are you 18 or under?', ['Yes', 'No'], {}, null],
    ['Are you under 18?', ['Yes', 'No'], {}, 1],
  ])('"%s" %j %j', (question, options, changes, index) => {
    expect(pick(question, options, changes)).toBe(index === null ? null : options[index]);
  });
});

describe('labels', () => {
  it.each<[string, string | null]>([
    ['Phone type', null],
    ['Phone', '+44 7700 900123'],
    ['Type your full name', 'Sam Example'],
    ['Legal first name', 'Sam'],
    ['Full legal name', 'Sam Example'],
    ['LinkedIn username', 'sam-example-0000'],
    ['LinkedIn', 'https://www.linkedin.com/in/sam-example-0000'],
  ])('"%s" %s', (label, answer) => {
    expect(text(label)).toBe(answer);
  });

  it.each<[string, string[]]>([
    ['Previous employer', ['Phone', 'Email', 'Address', 'City', 'Country', 'Start date']],
    ['Spouse', ['Name', 'Full name', 'Email', 'Phone']],
    ['Dependents', ['Name', 'Date of birth', 'Address']],
    ['Emergency contact', ['Full name', 'Phone', 'Email']],
    ['High school', ['School', 'City', 'Degree']],
    ['Employment history', ['Company', 'Name', 'Phone', 'Earliest start date', 'Location']],
    ['Family member at the company', ['Name', 'Email']],
    ['Acknowledgement', ['Name', 'Full name']],
    ['Declaration', ['Full name']],
  ])('in the section "%s" are about something else: %j', (section, labels) => {
    const changes = { answers: { voluntary: { dateOfBirth: '1990-01-31' } } };
    for (const label of labels) expect(text(label, changes, { section })).toBeNull();
    const born = fieldOf('Date of birth', 'date', [], { section });
    if (labels.includes('Date of birth')) expect(ask(changes, born)).toBeNull();
  });

  it('a section about the user changes nothing', () => {
    for (const section of ['Personal information', 'Work History & Questions', 'Education'])
      expect(text('Your LinkedIn profile', {}, { section })).toMatch(/linkedin/);
    expect(text('Full name', {}, { section: 'Application form' })).toBe('Sam Example');
  });
});

describe('an answer kept for all jobs', () => {
  /** What another company's form gets from an answer the user kept on Acme's. */
  const kept = (question: string, answer: string, options: string[] = []) => {
    const changes: Changes = { company: 'Zeta Systems', saved: { [question]: answer } };
    const field: Partial<Field> = options.length > 0 ? { kind: 'choice', options } : {};
    return ask(
      { ...changes, answers: { workCountries: [], citizenships: [] } },
      fieldOf(question, 'text', [], field),
    );
  };

  it.each([
    'Are you a former employee?',
    'Are you a current or former employee?',
    'Are you related to any current employee?',
    'Do you know anyone at the firm?',
    'Have you previously interviewed with the firm?',
    'Have you previously been employed by the company or its subsidiaries?',
    'Do you have a friend working at the company?',
    'Have you used the product before?',
    'Were you referred by an employee?',
    'What attracted you to apply?',
    'What about this posting interests you?',
    'What excites you about the mission?',
    'Why should we hire you?',
    'Why do you want to join?',
    'Message to the hiring team',
    // Another place, range or country.
    'Do you live within 30 miles?',
    'Can you commute to London?',
    'Are you a local candidate?',
    'Are you open to this location?',
    'Are you comfortable with the range?',
    'Is the salary range acceptable?',
    'Are you comfortable with the budget of 60k?',
    'What is your expected package?',
    'Are you a citizen?',
    'Are you a resident?',
    'Immigration status',
    'Can you be legally employed without restrictions?',
    'Are you legally employable?',
    'Do you hold a residence permit?',
    'Do you have the legal right to be employed?',
    // Boxes for anything, about whatever came before.
    'Comments',
    'Details',
    'Additional information',
    'Anything else?',
    'Explain why',
    'Why?',
  ])('"%s" is asked of every company anew', (question) => {
    expect(kept(question, 'Yes')).toBeNull();
    expect(kept(question, 'Yes', ['Yes', 'No'])).toBeNull();
  });

  it.each([
    'How did you hear about us?',
    'How did you hear about this job?',
    'How did you first learn about this role?',
    'How did you find out about this opportunity?',
    'Where did you hear about this position?',
    'How did you hear about Zeta Systems?',
  ])('"%s" is never answered from another company', (question) => {
    expect(kept(question, 'A friend at Example Corp told me')).toBeNull();
    expect(kept(question, 'LinkedIn')).toBeNull();
    expect(kept(question, 'LinkedIn', ['LinkedIn', 'Other'])).toBeNull();
  });

  it('a text written to one company goes to no other', () => {
    expect(kept('Introduce yourself', 'Hi Acme team, I build robots')).toBeNull();
    expect(kept('Introduce yourself', 'I like what your company does')).toBeNull();
    expect(kept('Introduce yourself', 'I build robots')).toBe('I build robots');
  });

  it.each([
    'How many years of experience do you have with Python?',
    'Which languages do you speak?',
    'Do you have a valid driving licence?',
    'Describe a time you led a team',
    'Do you have experience with web applications?',
    'What is your favourite programming language?',
  ])('"%s" has the same answer everywhere', (question) => {
    expect(kept(question, 'Yes')).toBe('Yes');
  });

  it('pay only where its currency is the one paid in', () => {
    const changes = (countries: string[]): Changes => ({
      countries,
      answers: { pay: {} },
      saved: { 'Desired salary': '€70,000' },
    });
    expect(text('Desired salary', changes(['DE', 'IE']))).toBe('€70,000');
    expect(text('Desired salary', changes(['GB']))).toBeNull();
    expect(text('Desired salary', changes([]))).toBeNull();
  });

  it('never the answer to a question with another currency, sign or word', () => {
    const saved = (question: string, answer: string, asked: string, countries = ['US']) =>
      text(asked, { countries, answers: { pay: {} }, saved: { [question]: answer } });
    expect(saved('Annual pay (€)', '60000', 'Annual pay (€)', ['DE'])).toBe('60000');
    expect(saved('Annual pay (€)', '60000', 'Annual pay ($)')).toBeNull();
    expect(saved('Annual pay (€)', '60000', 'Annual pay (₹)', ['IN'])).toBeNull();
    expect(saved('Annual pay ($)', '€60,000', 'Annual pay ($)')).toBeNull();
    expect(saved('Annual pay (£)', '$60,000', 'Annual pay (£)', ['GB'])).toBeNull();
    expect(saved('Annual pay in USD', '€60,000', 'Annual pay in USD')).toBeNull();
    expect(saved('> 5 years of Go?', 'Yes', '< 5 years of Go?')).toBeNull();
    expect(saved('पति का नाम', 'A', 'पिता का नाम')).toBeNull(); // husband's name, father's name
  });

  it('a question too long to be saved whole is left', () => {
    const start = 'x '.repeat(500);
    expect(kept(`${start}Do you like Go?`, 'Yes')).toBeNull();
  });

  it.each([
    'I accept the Terms & Conditions',
    'Do you accept the terms?',
    'I accept',
    'Ich stimme der Datenschutzerklärung zu',
    'Einwilligung zur Datenverarbeitung',
    'Ich habe die Datenschutzhinweise gelesen',
    'J’accepte la politique de confidentialité',
    'Je consens au traitement de mes données',
    'Acepto la política de privacidad',
    'Autorizo el tratamiento de mis datos',
    'Accetto i termini e le condizioni',
    'Ik ga akkoord met het privacybeleid',
    'Can we keep your CV on file?',
    'May we store your data for 12 months?',
    'May the company retain your application?',
    'Would you like to receive text messages about your application?',
    'I confirm that I am 18 years or older',
    'I confirm that I am authorized to work in the US',
  ])('a consent or statement is never given: "%s"', (question) => {
    for (const answer of ['Yes', 'Ja', 'Oui', 'Sí'])
      expect(kept(question, answer, [answer, 'No'])).toBeNull();
    expect(ask({ job: { [question]: 'Yes' } }, fieldOf(question, 'yes_no'))).toBeNull();
    expect(ask({}, fieldOf(question, 'yes_no'))).toBeNull();
  });

  it.each([
    ['Jag godkänner villkoren för behandling av personuppgifter', 'Ja'],
    ['Kişisel verilerimin işlenmesine izin veriyorum', 'Evet'],
    ['Souhlasím se zpracováním osobních údajů', 'Ano'],
    ['個人情報の取り扱いに同意します', 'はい'],
  ])('nor in a language no rule knows: "%s"', (question, answer) => {
    const kept = { [question]: answer };
    const list = fieldOf(question, 'choice', [answer, 'X']);
    expect(ask({ company: 'Zeta Systems', saved: kept }, list)).toBeNull();
    expect(ask({ job: kept }, list)).toBeNull();
  });

  it.each([
    'Which of these languages do you speak?',
    'Highest level of education completed',
    'Level of English proficiency',
    'Favourite programming language for backend work',
  ])('a list in English is no consent: "%s"', (question) => {
    const kept = { [question]: 'B' };
    const list = fieldOf(question, 'choice', ['A', 'B', 'C', 'D']);
    expect(ask({ saved: kept, education: [] }, list)).toEqual(['B']);
    expect(ask({ job: kept }, list)).toEqual(['B']);
  });
});
