import type { ProfileAnswers } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import type { Field, Meaning } from '../form/types';
import { answerFor, needsOptions, rowCounts } from './index';
import { asksOf } from './wording';
import {
  ON_A_VISA,
  SAM,
  TODAY,
  US_CITIZEN,
  US_RESIDENT,
  ask,
  fieldOf,
  pick,
  planFor,
  short,
  text,
  yesNo,
  type Changes,
} from './made-up';

/**
 * Wordings close to real ones but changed, to see that a small change in the question changes the
 * answer, or leaves it. The questions here are made up unless a comment names the form; those of
 * real forms are in questions.spec.ts.
 */

const voluntary = (answers: ProfileAnswers['voluntary']): Changes => ({
  answers: { voluntary: answers },
});
const work = (answers: ProfileAnswers['work']): Changes => ({ answers: { work: answers } });
const home = (answers: ProfileAnswers['home']): Changes => ({
  answers: { home: { ...SAM.home, ...answers } },
});

describe('names', () => {
  it.each<[string, string | null, string | null]>([
    ['Sam Example', 'Sam', 'Example'],
    ['  Sam   Example ', 'Sam', 'Example'],
    ['Example, Sam', 'Sam', 'Example'],
    ['Anne-Marie Example-Smith', 'Anne-Marie', 'Example-Smith'],
    ['Ludwig van Example', 'Ludwig', 'van Example'],
    ['Ana de la Example', 'Ana', 'de la Example'],
    // One word: it is the first name, and there is no last one.
    ['Sam', 'Sam', null],
    // The first word is the first name, and the rest the last: a father's name goes with the family's.
    ['Sam James Example', 'Sam', 'James Example'],
    ['Rami Fadi Example', 'Rami', 'Fadi Example'],
    ['Maria del Carmen Example', 'Maria', 'del Carmen Example'],
    ['Example, Sam James', 'Sam James', 'Example'],
    // "Abdul" is half a first name.
    ['Abdul Karim Example', 'Abdul Karim', 'Example'],
    ['Abdul Example', null, null],
    ['山田 太郎', null, null],
  ])('"%s" is %s and %s', (fullName, first, last) => {
    const changes = { answers: { contact: { fullName } } };
    expect(text('First name', changes, { meaning: 'first_name' })).toBe(first);
    expect(text('Last Name', changes)).toBe(last);
    expect(text('Full name', changes)).toBe(fullName.trim().replace(/\s+/g, ' '));
  });

  it('a first name saved once splits a long name everywhere', () => {
    const changes = {
      answers: { contact: { fullName: 'Sam James Example' } },
      saved: { 'First name': 'Sam James' },
    };
    expect(text('Legal First Name', changes)).toBe('Sam James');
    expect(text('Prénom', changes, { meaning: 'first_name' })).toBe('Sam James');
    expect(text('Surname', changes)).toBe('Example');
  });

  it('a first name given in other letters still leaves the rest; one that does not fit leaves it', () => {
    const given = (first: string) => ({
      answers: { contact: { fullName: 'Sam James Example' } },
      saved: { 'First name': first },
    });
    expect(text('Last name', given('sam james'))).toBe('Example');
    expect(text('Last name', given('Sám James'))).toBe('Example');
    // Not a part of the full name: what is left of it is nobody's guess.
    expect(text('Last name', given('Samuel James'))).toBeNull();
    expect(text('First name', given('Samuel James'))).toBe('Samuel James');
  });

  it('a last name saved once is kept, and the first is the rest', () => {
    const changes = {
      answers: { contact: { fullName: 'Sam James Example' } },
      saved: { 'Last name': 'Example' },
    };
    expect(text('First name', changes)).toBe('Sam James');
    expect(text('Last name', changes)).toBe('Example');
  });

  it('a first and last name in the profile come before a saved answer and the split', () => {
    const contact = { fullName: 'Rami Fadi Example', firstName: 'Rami Fadi', lastName: 'Example' };
    const changes = { answers: { contact }, saved: { 'First name': 'Rami' } };
    expect(text('First name', changes)).toBe('Rami Fadi');
    expect(text('Last name', changes, { meaning: 'last_name' })).toBe('Example');
    expect(text('Full name', changes)).toBe('Rami Fadi Example');
    const lastOnly = {
      answers: { contact: { fullName: 'Rami Fadi Example', lastName: 'Example' } },
    };
    expect(text('First name', lastOnly)).toBe('Rami Fadi');
    const noFull = { answers: { contact: { firstName: 'Rami', lastName: 'Example' } } };
    expect(text('First name', noFull)).toBe('Rami');
    expect(text('Surname', noFull)).toBe('Example');
    expect(text('Full name', noFull)).toBeNull();
  });

  it.each([
    'Name of the person who referred you',
    'Manager’s name',
    'Company name',
    'Project name',
    'Middle name',
    'Nickname',
    'Username',
    'Legal First Name (if different)',
    'Legal Name (if different than above)',
    'Your name in Chinese characters',
    'Emergency contact full name',
  ])('"%s" is not the user’s name', (question) => {
    expect(text(question)).toBeNull();
  });

  it('a field the site calls the full name, but labels otherwise, gets what the label asks', () => {
    // Ashby's own name field, as labelled on a real form (numerixs-quant) next to "Last Name".
    expect(text('First Name', {}, { meaning: 'full_name' })).toBe('Sam');
    expect(text('Nom et prénom', {}, { meaning: 'full_name' })).toBe('Sam Example');
  });

  it('a preferred name is asked again only when the form insists', () => {
    const field = { meaning: 'preferred_name' as Meaning };
    expect(text('Preferred First Name', {}, { ...field, required: true })).toBe('Sam');
    expect(text('Preferred First Name', {}, { ...field, required: false })).toBeNull();
  });

  it('name, email and date in a signature, or about somebody else, are left', () => {
    const section = 'Voluntary Self-Identification of Disability';
    expect(text('Name', {}, { section })).toBeNull();
    expect(text('Signature')).toBeNull();
    for (const section of ['References', 'Emergency contact'])
      for (const question of ['Full name', 'Email', 'Phone', 'Current company'])
        expect(text(question, {}, { section })).toBeNull();
  });
});

describe('contact, address and links', () => {
  it.each([
    ['E-Mail-Adresse', 'sam.example@example.com'],
    ['Correo electrónico', 'sam.example@example.com'],
    ['Confirm your email address', 'sam.example@example.com'],
    ['Mobile phone number', '+44 7700 900123'],
    ['Telefonnummer', '+44 7700 900123'],
    ['Postcode', 'N1 1AA'],
    ['Street address', '12 Example Street'],
    ['City', 'London'],
    ['Stadt', 'London'],
    ['Country', 'United Kingdom'],
    ['Current city and country', 'London, United Kingdom'],
    ['What is your current location? (City, State, Country)', 'London, England, United Kingdom'],
    ['In which country do you reside?', 'United Kingdom'],
    ['LinkedIn profile URL (required)', 'https://www.linkedin.com/in/sam-example-0000'],
    ['GitHub username', 'sam-example-0000'],
    ['Personal website', 'https://sam.example.com'],
  ])('"%s" is %s', (question, answer) => {
    expect(text(question)).toBe(answer);
  });

  it.each([
    'Work email of your manager',
    'Email address of a referee',
    'WhatsApp number',
    'Address line 2',
    'County',
    'Company address',
    'City of birth',
    'Which city would you like to work in?',
    'Which location are you applying for?',
    'Preferred location',
    'In which country do you currently work?',
    'Which countries have you lived in?',
    'Company website',
    'LinkedIn profile of someone who can vouch for you',
    'LinkedIn password',
    'What is your GitLab username?',
    'Which GitHub project are you most proud of?',
    'Twitter URL',
    'Other website',
    'If located in the US, in what city and state do you reside?',
  ])('"%s" is left', (question) => {
    expect(text(question)).toBeNull();
  });

  it('a portfolio falls back on GitHub only where the form asks for either', () => {
    const contact = { github: 'https://github.com/sam-example-0000' };
    expect(text('Portfolio / GitHub', { answers: { contact } })).toBe(contact.github);
    expect(text('Portfolio', { answers: { contact } })).toBeNull();
  });

  it('an address with a part missing is left', () => {
    expect(text('Address', home({ street: null }))).toBeNull();
    expect(text('Current location', home({ city: null }))).toBeNull();
    expect(text('Address', home({ region: null }))).toBe(
      '12 Example Street, London, N1 1AA, United Kingdom',
    );
  });

  it('a place search gets the place in parts', () => {
    const field = fieldOf('Location (City)', 'text', [], { meaning: 'location' });
    expect(answerFor(field, [], planFor({}), TODAY)).toEqual({
      answer: {
        kind: 'text',
        text: 'London, United Kingdom',
        place: { city: 'London', region: 'England', country: 'United Kingdom' },
      },
      source: 'profile',
    });
  });

  it('where to work is not where the user lives, also in the site’s own location field', () => {
    // Ashby's own location field, as labelled on a real form (n8n).
    const question = 'What would be your preferred main location for your contract?';
    expect(text(question, {}, { meaning: 'location' })).toBeNull();
    expect(text('Which country are you based in?', {}, { meaning: 'location' })).toBe(
      'United Kingdom',
    );
  });

  it('a phone number box for digits only is left', () => {
    expect(ask({}, fieldOf('Contact Number', 'number'))).toBeNull();
  });

  it('the country of the phone number is the one its code names', () => {
    const country = (options: string[], changes: Changes = {}) =>
      ask(changes, fieldOf('Country', 'choice', options, { meaning: 'phone_country' }));
    const options = ['France +33', 'Guernsey +44', 'United Kingdom +44', 'United States +1'];
    expect(country(options)).toEqual(['United Kingdom +44']);
    const contact = { phone: '+33 6 00 00 00 00' };
    expect(country(options, { answers: { contact } })).toEqual(['France +33']);
    // +44 with a home elsewhere: the United Kingdom or Guernsey?
    expect(country(options, home({ country: 'FR' }))).toBeNull();
    expect(country(options, { answers: { contact: { phone: '07700 900123' } } })).toBeNull();
  });
});

describe('countries in the form’s own list', () => {
  it.each([
    [['United Kingdom of Great Britain and Northern Ireland', 'Ireland'], 0],
    [['Great Britain', 'Ukraine'], 0],
    [['UK', 'USA'], 0],
    [['DE', 'FR', 'GB'], 2],
    [['Frankreich', 'Vereinigtes Königreich'], 1],
    [['Estados Unidos', 'Reino Unido'], 1],
    [['United Arab Emirates', 'United States', 'United Kingdom'], 2],
  ])('%j', (options, index) => {
    expect(pick('What is your current country of residence?', options)).toBe(options[index]);
  });

  it('a part of the country, or a list without it, is left', () => {
    expect(pick('Country', ['Ireland', 'Northern Ireland'])).toBeNull();
    expect(pick('Country', ['Scotland', 'Wales'])).toBeNull();
    expect(pick('Country', ['United States', 'Other'])).toBeNull();
  });

  it('a list without the country they live in takes its one "other", where it asks where they live', () => {
    const inLebanon = home({ country: 'LB', city: 'Beirut', region: null });
    // Stripe, on Greenhouse (cut).
    const stripe = 'Please select the country where you currently reside.';
    const stripeList = ['Canada', 'Germany', 'The Netherlands', 'UAE', 'UK', 'US', 'Other'];
    expect(pick(stripe, stripeList, inLebanon)).toBe('Other');
    expect(pick(stripe, stripeList)).toBe('UK');
    const live = 'Which country do you live in?';
    expect(pick(live, ['Germany', 'France', 'Other'], inLebanon)).toBe('Other');
    expect(pick(live, ['United States', 'Rest of the World'], inLebanon)).toBe('Rest of the World');
    expect(pick('Country of residence', ['Spain', 'Country not listed'], inLebanon)).toBe(
      'Country not listed',
    );
    expect(pick(live, ['Germany', 'France', 'Other'])).toBe('Other');
    // Their country is there, under any name.
    expect(pick(live, ['Liban', 'Other'], inLebanon)).toBe('Liban');
    expect(pick(live, ['LB', 'Other'], inLebanon)).toBe('LB');
    // Two that may be meant, or a region that may hold their country.
    expect(pick(live, ['Germany', 'Other', 'Not listed'], inLebanon)).toBeNull();
    expect(pick(live, ['Europe', 'Middle East', 'Other'], inLebanon)).toBeNull();
    expect(pick(live, ['Germany', 'France'], inLebanon)).toBeNull();
    // Where they would work, their passport, or a country that is no more than a field.
    expect(pick('Which country would you work from?', ['Germany', 'Other'], inLebanon)).toBeNull();
    expect(pick('Country of citizenship', ['Germany', 'Other'], inLebanon)).toBeNull();
    expect(
      pick(
        'Please select the country or countries you anticipate working in for the role.',
        ['Germany', 'Other'],
        inLebanon,
      ),
    ).toBeNull();
    expect(pick('Country', ['Germany', 'Other'], inLebanon)).toBeNull();
  });

  it.each([
    ['KR', ['Korea, Democratic People’s Republic of', 'Korea, Republic of'], 1],
    ['CD', ['Congo, Republic of the', 'Congo, Democratic Republic of the'], 1],
    ['NE', ['Nigeria', 'Niger'], 1],
    ['GN', ['Guinea-Bissau', 'Equatorial Guinea', 'Papua New Guinea', 'Guinea'], 3],
    ['CZ', ['Czech Republic', 'Slovakia'], 0],
    ['US', ['United States Minor Outlying Islands', 'United States of America (USA)'], 1],
  ])('%s is not mistaken for a neighbour on the list', (country, options, index) => {
    expect(pick('Country', options, home({ country }))).toBe(options[index]);
  });

  it('a list of places takes the region or the country, never an office', () => {
    const current = 'Current Location';
    // Dropbox's list on Greenhouse, cut.
    const places = ['Canada - Alberta', 'Canada - Ontario', 'United Kingdom'];
    expect(pick(current, places)).toBe('United Kingdom');
    expect(pick(current, places, home({ country: 'CA', region: 'Ontario', city: 'Toronto' }))).toBe(
      'Canada - Ontario',
    );
    expect(
      pick(current, places, home({ country: 'CA', region: 'Manitoba', city: 'Winnipeg' })),
    ).toBeNull();
    expect(pick('Location', ['London', 'Berlin'])).toBeNull();
    expect(pick('Where are you based?', ['London, ON', 'Toronto, ON'])).toBeNull();
    expect(pick('Where are you based?', ['London, England', 'Toronto, ON'])).toBe(
      'London, England',
    );
    expect(pick('Where would you like to be based?', ['London', 'Berlin'])).toBeNull();
    expect(pick('Where are you based?', ['Berlin', 'London', 'Willing to relocate'])).toBe(
      'London',
    );
  });

  it.each([
    ['Do you live in the US?', 'No'],
    ['Do you live in the UK or Ireland?', 'Yes'],
    ['Are you currently based in London, UK?', 'Yes'],
    ['Are you currently located in Athens, Greece?', 'No'],
    ['Are you currently located in Leeds, UK?', null],
    ['Do you live in Northern Ireland?', null],
    ['Do you live in New Mexico?', null],
    ['Do you live outside the UK?', null],
    ['Do you not live in the UK?', null],
    ['Do you live in the UK with your parents?', null],
  ])('"%s" %s', (question, answer) => {
    expect(yesNo(question)).toBe(answer);
  });
});

const US: Changes = { countries: ['US'] };
const DE: Changes = { countries: ['DE'] };
const CA: Changes = {
  countries: ['CA'],
  answers: { workCountries: [{ country: 'CA', authorized: true, needsSponsorship: false }] },
};

describe('may the user work there, and do they need a visa', () => {
  it.each<[string, Changes, string | null]>([
    // The country the question names, not the job's.
    ['Are you authorized to work in the UK?', US, 'Yes'],
    ['Are you legally authorized to work in the United States?', {}, 'No'],
    ['Are you authorized to work in the country where this job is located?', US, 'No'],
    ['Are you authorized to work in the country where you currently live?', US, 'Yes'],
    ['Do you have the right to work in Germany?', {}, 'No'],
    ['Are you authorized to work in the US and Germany?', {}, 'No'],
    ['Are you authorized to work in the US or the UK?', {}, null],
    ['Are you authorized to work in Canada?', US, null],
    ['Are you authorized to work in the US and Canada?', US, null],
    ['Are you authorized to work in Georgia?', US, null],
    ['Are you authorized to work in Europe?', DE, null],
    ['Are you authorized to work outside the US?', {}, null],
    ['Do you have the right to work in the country where you currently work?', {}, null],
    ['Are you authorized to work in the country where this job is located?', {}, 'Yes'],
    [
      'Are you authorized to work in the country where this job is located?',
      { countries: [] },
      null,
    ],
    [
      'Are you authorized to work in the country where this job is located?',
      { countries: ['GB', 'US'] },
      null,
    ],
    ['Are you authorized to work in the United States?', ON_A_VISA, 'Yes'],
    ['Are you authorized to work in the United States without sponsorship?', ON_A_VISA, 'No'],
    ['Are you authorized to work in the United States for any employer?', ON_A_VISA, null],
    ['Are you authorized to work in the United States for any employer?', US_RESIDENT, 'Yes'],
    ['Are you authorized to work in the United States?', US_CITIZEN, 'Yes'],
    ['Are you authorised to work in the US without any restrictions?', US_RESIDENT, null],
    ['Will you now or in the future require sponsorship?', ON_A_VISA, 'Yes'],
    ['Will you now or in the future require sponsorship?', US_CITIZEN, 'No'],
    ['Do you now, or will you ever, need a visa sponsored to work here?', DE, 'Yes'],
    ['Do you need us to sponsor your visa?', {}, 'No'],
    ['Will you require Bank of Ireland to sponsor a visa?', { company: 'Bank of Ireland' }, 'No'],
    ['I do not require sponsorship to work in the UK', {}, 'Yes'],
    ['I am legally authorized to work in the UK without sponsorship', US, 'Yes'],
    ['Do you require a visa to work in the EU?', DE, 'Yes'],
    ['Do you have a valid work permit for Germany?', {}, 'No'],
    ['Do you have a valid work permit for the UK?', {}, null],
    // Other languages, with the countries of the job.
    ['Brauchen Sie ein Visum, um in Deutschland zu arbeiten?', {}, 'Yes'],
    ['Haben Sie eine gültige Arbeitserlaubnis für Deutschland?', {}, 'No'],
    ['Avez-vous besoin d’un parrainage pour travailler au Canada ?', CA, 'No'],
    // Valsoft, on Workable: both languages ask the same.
    [
      'Êtes-vous autorisé(e) à travailler au Canada ? / Are you authorized to work in Canada?',
      CA,
      'Yes',
    ],
    ['¿Tiene permiso para trabajar en España?', { countries: ['ES'] }, null],
    // About something else.
    ['Do you understand that we cannot sponsor visas for this role?', {}, null],
    ['We are unable to sponsor visas. Are you OK with this?', {}, null],
    ['Have you ever been refused the right to work in the UK?', {}, null],
    ['Has your employer ever sponsored your visa?', {}, null],
    ['Is your right to work in the UK time-limited?', {}, null],
    ['Does your spouse have the right to work in the UK?', {}, null],
    ['Are you authorized to work overtime?', {}, null],
    ['Are you eligible to work in the US on a TN visa?', ON_A_VISA, null],
    [
      'Are you legally authorized to work in the U.S. or do you require sponsorship?',
      ON_A_VISA,
      null,
    ],
    ['Are you not authorized to work in the UK?', {}, null],
    ['If not, do you hold a valid work authorization?', {}, null],
    ['Do you sponsor any open source projects?', {}, null],
    ['Have you led a sponsorship programme?', {}, null],
    ['Will you be authorized to work in the UK by your start date?', US, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });

  it('as text only when Yes or No says it all', () => {
    expect(text('Do you require visa sponsorship now or in the future?', US)).toBe('Yes');
    expect(text('Do you require visa sponsorship, and if so which type?')).toBe('No');
    expect(text('Do you require visa sponsorship, and if so which type?', US)).toBeNull();
    expect(text('Do you have the right to work in the UK? Specify your citizenship.')).toBeNull();
    expect(text('What type of visa do you hold?')).toBeNull();
    // A status asked in words is said in words: permission.spec.ts.
    expect(text('Work authorization status')).toBe('UK citizen.');
    expect(text('What is your current visa status or legal right to work in the UK?')).toBe(
      'UK citizen.',
    );
  });

  it('the locations chosen in the answer before are not known to the rules: both questions are left, unless an answer was kept for this job', () => {
    // Stripe, on Greenhouse (Frontend Engineer, Payments & Risk, 8289422): the question before is
    // "Please select the country or countries you anticipate working in ...", a list of boxes.
    const authorized =
      'Are you authorized to work in the location(s) you selected in your previous response?';
    const sponsor =
      'Will you require Stripe to sponsor you for a work permit now or in the future for the location(s) you selected in in your previous response?';
    const inLebanon: Changes = {
      answers: {
        home: { country: 'LB', city: 'Beirut', region: null },
        citizenships: ['LB'],
        workCountries: [{ country: 'GB', authorized: false, needsSponsorship: true }],
      },
    };
    const people: Changes[] = [{}, US, DE, ON_A_VISA, US_CITIZEN, US_RESIDENT, inLebanon];
    for (const person of people)
      for (const question of [authorized, sponsor])
        expect(pick(question, ['Yes', 'No'], { ...person, company: 'Stripe' })).toBeNull();
    const kept = { company: 'Stripe', job: { [sponsor]: 'Yes' } };
    expect(pick(sponsor, ['Yes', 'No'], kept)).toBe('Yes');
    expect(pick(authorized, ['Yes', 'No'], kept)).toBeNull();
    const keptNo = { company: 'Stripe', job: { [authorized]: 'No' } };
    expect(pick(authorized, ['Yes', 'No'], keptNo)).toBe('No');
  });

  describe('options say more than yes and no', () => {
    // Dropbox, on Greenhouse: the answers fit another question than the one asked.
    const dropbox = [
      'No, I can work for any employer in the offer location without sponsorship',
      'Yes, I require sponsorship for work authorization in the offer location',
    ];
    const any = 'Are you currently authorized to work for any employer in the country outlined?';
    // adjoe, on Ashby.
    const adjoe = [
      'Yes, I need a visa to start the job',
      'I currently have a valid visa, but will require support in the future',
      'No, I do not require a visa now or in the future',
    ];
    const sponsor = 'Will you now or in the future require visa sponsorship?';
    // Hadrian, on Ashby.
    const hadrian = [
      'I am authorized to work in the United States for any employer',
      'I am authorized to work in the United States for my present employer only',
      'I require sponsorship to work in the United States',
      'I am not authorized to work in the United States',
      'My status to work in the United States is unknown',
    ];
    // Monzo, on Greenhouse.
    const monzo = [
      "I'm a citizen or have permanent residency",
      'I have a visa which gives me the permanent right to work',
      'I have a visa which gives me temporary right to work',
      "I'd need Monzo to sponsor my visa to work in this location",
    ];
    const status = 'Please confirm your Right to Work status in the location of this job.';
    // Pensive, on Ashby.
    const pensive = [
      'I am legally authorized to work for any employer in the United States',
      'I require, or will require in the future, sponsorship for work authorization (e.g., O-1)',
      'Not sure yet',
    ];
    // Centrapay, on Workable.
    const newZealand = [
      'NZ / AU Citizen',
      'NZ Residents visa',
      'NZ Work visa',
      'Not entitled to work in New Zealand',
    ];
    const NZ: Changes = {
      countries: ['NZ'],
      answers: { workCountries: [{ country: 'NZ', authorized: false, needsSponsorship: true }] },
    };
    it.each<[string, string[], Changes, number | null]>([
      // The yes or no of each says the opposite of the rest.
      [any, dropbox, US, null],
      [any, dropbox, US_CITIZEN, null],
      [any, dropbox, ON_A_VISA, null],
      [sponsor, adjoe, US, 0],
      // Allowed on which visa, and does it last until they start?
      [sponsor, adjoe, ON_A_VISA, null],
      [sponsor, adjoe, US_CITIZEN, 2],
      ['Are you authorized to work in the United States?', hadrian, {}, null],
      ['Are you authorized to work in the United States?', hadrian, US_RESIDENT, 0],
      ['Are you authorized to work in the United States?', hadrian, ON_A_VISA, null],
      [status, monzo, {}, 0],
      [status, monzo, { ...DE, company: 'Monzo' }, 3],
      [status, monzo, US_RESIDENT, null],
      ['Work Authorization', pensive, US, 1],
      ['Work Authorization', pensive, US_CITIZEN, 0],
      ['Which best describes your right to work and live in New Zealand?', newZealand, NZ, 3],
      ['Which best describes your right to work and live in New Zealand?', newZealand, {}, null],
      // GitLab, on Greenhouse, cut: which visa is not known.
      [sponsor, ['No', 'Yes, H-1B', 'Yes, but not one of the visas listed here'], {}, 0],
      [sponsor, ['No', 'Yes, H-1B', 'Yes, but not one of the visas listed here'], US, null],
      // Trivago, on Greenhouse, cut.
      [
        'Do you require a visa/work permit to work in the EU?',
        ['No, because I have a residence permit based on family reunion.', 'Yes'],
        DE,
        1,
      ],
      ['Are you authorized to work in the UK?', ['Yes, in the US', 'Yes, in the UK'], {}, null],
      ['Are you authorized to work in the UK?', ['I agree'], {}, null],
      // Not allowed now, but "with sponsorship": "No" and "Yes" are both true.
      [
        'Are you authorized to work in the US?',
        ['Yes, without sponsorship', 'Yes, with sponsorship', 'No'],
        US,
        null,
      ],
      // Another country's citizen.
      ['Right to work status', ['British citizen', 'Require sponsorship'], US_CITIZEN, null],
      ['Right to work status', ['British citizen', 'Require sponsorship'], {}, 0],
    ])('"%s" %j %j', (question, options, changes, index) => {
      expect(pick(question, options, changes)).toBe(index === null ? null : options[index]);
    });
  });
});

describe('citizenship', () => {
  it.each<[string, Changes, string | null]>([
    ['Are you a U.S. citizen?', US_CITIZEN, 'Yes'],
    ['Are you a U.S. citizen?', {}, 'No'],
    ['Are you a U.S. citizen?', { answers: { citizenships: [] } }, null],
    ['Are you a US citizen or a permanent resident?', US_RESIDENT, null],
    ['Are you a US citizen or a permanent resident?', US, 'No'],
    ['Are you a British citizen?', {}, 'Yes'],
    ['Are you a UK national?', {}, 'Yes'],
    ['Are you a British passport holder?', {}, null],
    ['Are you a national of a Member State of the European Union?', {}, 'No'],
    [
      'Are you a national of a Member State of the European Union?',
      { answers: { citizenships: ['GB', 'IE'] } },
      'Yes',
    ],
    ['Are you a citizen of the EEA?', { answers: { citizenships: ['NO'] } }, null],
    ['Are you a non-US citizen?', {}, null],
    ['Are you a dual citizen?', {}, null],
    ['Are you married to a US citizen?', {}, null],
    ['Are you a US citizen or eligible to obtain a security clearance?', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });

  it('from a list, as countries or as nationalities', () => {
    const both = { answers: { citizenships: ['GB', 'IE'] } };
    const list = (options: string[], changes: Changes = {}) =>
      ask(changes, fieldOf('Your Citizenship(s) (select all that apply)', 'multi_choice', options));
    // Trivago, on Greenhouse, cut.
    expect(list(['Afghan', 'American', 'British', 'Irish'])).toEqual(['British']);
    expect(list(['British', 'Irish', 'Italian'], both)).toEqual(['British', 'Irish']);
    expect(list(['British', 'Italian'], both)).toBeNull();
    expect(pick('Nationality', ['Ireland', 'United Kingdom'])).toBe('United Kingdom');
    expect(pick('Nationality', ['Ireland', 'United Kingdom'], both)).toBeNull();
    expect(text('Nationality', both)).toBe('United Kingdom, Ireland');
    expect(text('Which past citizenships have you held, if any?')).toBeNull();
  });
});

describe('moving, offices and travel', () => {
  const MOVES = work({ ...SAM.work, relocate: true });
  const REMOTE = work({ ...SAM.work, onsite: false });
  it.each<[string, Changes, string | null]>([
    ['Are you willing to relocate?', {}, 'No'],
    ['Are you willing to relocate?', MOVES, 'Yes'],
    ['Are you willing to relocate to Berlin for this role?', DE, 'No'],
    // They may live close enough already: "No" would be wrong.
    ['Are you willing to relocate to Manchester?', {}, null],
    ['Are you willing to relocate to London?', DE, null],
    ['Are you located in or willing to relocate to Berlin?', DE, null],
    ['Are you located in or willing to relocate to Berlin?', { ...MOVES, ...DE }, 'Yes'],
    ['Are you willing to relocate at your own expense?', MOVES, null],
    ['Are you willing to relocate within two weeks?', MOVES, null],
    ['Are you unwilling to relocate?', {}, null],
    ['Are you willing to relocate to a different country every year?', MOVES, null],
    ['Are you relocating to Berlin?', MOVES, null],
    ['Have you relocated for work before?', {}, null],
    ['Would you need relocation assistance?', {}, null],

    ['Are you able to work from our Berlin office 3 days a week?', { ...DE, ...REMOTE }, 'No'],
    ['Are you able to work from our Berlin office 3 days a week?', DE, null],
    [
      'Are you able to work from our Berlin office 3 days a week?',
      { ...work({ onsite: true, relocate: true }), ...DE },
      null,
    ],
    ['Are you able to work from our London office 3 days a week?', {}, 'Yes'],
    ['Are you able to work from our Leeds office 3 days a week?', {}, null],
    ['Are you comfortable with hybrid work?', {}, 'Yes'],
    ['Are you comfortable with hybrid work?', US, null],
    ['Are you comfortable working remotely, without an office?', {}, null],
    ['Are you able to work in the office on weekends?', {}, null],
    ['Do you work in an office?', {}, null],
    ['Are you comfortable working on-site night shifts in London?', {}, null],
    ['Have you worked in a hybrid team before?', {}, null],

    ['Are you willing to travel?', {}, 'Yes'],
    ['Are you willing to travel occasionally?', {}, 'Yes'],
    ['Are you willing to travel up to 50% of the time?', {}, null],
    ['Are you willing to travel up to 50% of the time?', work({ travel: 'none' }), 'No'],
    ['Are you willing to travel up to 25% of the time?', work({ travel: 'often' }), 'Yes'],
    ['Are you willing to travel without any limitations?', work({ travel: 'often' }), null],
    ['Do you like to travel?', {}, null],

    ['Are you open to working as an independent contractor?', {}, 'Yes'],
    ['Are you open to working as a contractor?', work({ contractorOk: false }), 'No'],
    ['Have you worked as a contractor?', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });

  it('a third option is a reason to leave it', () => {
    // Middesk, on Ashby.
    const options = ['Yes', 'No', 'I am already located in the NY or SF area'];
    expect(pick('Are you open to relocation?', options, MOVES)).toBeNull();
    // adjoe, on Ashby.
    const feasible = [
      'Yes, I live within commuting distance.',
      'Yes, I am willing to relocate',
      'Yes, but I would require a relocation package/support',
      'No',
    ];
    expect(pick('Are you able to work on site in London?', feasible)).toBeNull();
  });
});

describe('pay', () => {
  const pays = (pay: ProfileAnswers['pay'], countries = ['GB']): Changes => ({
    countries,
    answers: { pay: { ...SAM.pay, ...pay } },
  });
  it.each<[string, Changes, string | null]>([
    ['Desired salary', {}, '65000 GBP per year'],
    ['What are your annual salary expectations in GBP?', US, '65000 GBP per year'],
    ['Salary expectations (£)', {}, '65000 GBP per year'],
    ['Salary expectations (USD)', US, null],
    ['Salary expectations in $', US, null],
    ['Salary expectations in €', {}, null],
    ['Desired monthly salary', {}, null],
    ['Desired hourly rate', {}, null],
    ['Desired day rate', {}, null],
    ['Expected rate', {}, null],
    ['Desired monthly salary', pays({ period: 'month', ask: 5000 }), '5000 GBP per month'],
    ['Desired annual salary', pays({ period: 'month', ask: 5000 }), null],
    ['Desired salary', pays({ currency: null }), null],
    ['Desired salary', pays({ period: null }), null],
    ['Desired net salary', {}, null],
    ['What is the lowest salary you would accept?', {}, null],
    ['What is your minimum salary expectation?', {}, null],
    ['What is your expected salary range?', {}, null],
    ['Expected total compensation including bonus and equity', {}, null],
    ['Is our salary range of £50,000 to £60,000 OK?', {}, null],
    ['What are your salary expectations and notice period?', {}, null],
    ['What is your current salary?', {}, null],
    ['What is your current salary?', pays({ current: 60000 }), '60000 GBP per year'],
    ['What is your current and expected salary?', pays({ current: 60000 }), null],
    ['Current salary (USD)', pays({ current: 60000 }), null],
    ['Expected CTC', {}, null],
    ['Gehaltsvorstellung (brutto/Jahr)', {}, '65000 GBP pro Jahr'],
    ['Prétentions salariales', {}, '65000 GBP par an'],
    ['Expectativas salariales', {}, '65000 GBP al año'],
    ['Why is salary important to you?', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(text(question, changes)).toBe(answer);
  });

  it.each<[string, Changes, string | null]>([
    ['Desired salary', {}, '65000'],
    ['Desired salary in GBP', US, '65000'],
    // A bare number is read in the job's own currency.
    ['Desired salary', US, null],
    ['Desired salary', { countries: [] }, null],
    ['Desired salary', pays({ period: 'month', ask: 5000 }), null],
    ['Desired salary', pays({ currency: 'EUR' }, ['DE', 'FR']), '65000'],
    ['What are your minimum salary expectations (including super)?', {}, null],
  ])('a number box: "%s" %j %s', (question, changes, answer) => {
    expect(ask(changes, fieldOf(question, 'number'))).toBe(answer);
  });

  it.each<[string[], number | null]>([
    [['£40,000 - £50,000', '£50,001 - £60,000', '£60,001 - £70,000', '£70,000+'], 2],
    [['Under £50k', '£50k-£80k', 'Over £80k'], 1],
    [['£50,000 - £65,000', '£65,000 - £80,000'], null],
    [['$50,000 - $60,000', '$60,000 - $70,000'], null],
    [['60.000€', '65.000€', '70.000€'], null],
    [['Low', 'High'], null],
  ])('bands %j', (options, index) => {
    const want = index === null ? null : options[index];
    expect(pick('What are your salary expectations?', options)).toBe(want);
  });
});

describe('years of experience', () => {
  const total = 'How many years of professional experience do you have?';
  it.each([
    'How many years of experience do you have with Java?',
    'How many years of relevant experience do you have?',
    'How many years of experience do you have in leading teams?',
    'Do you have at least 5 years of experience?',
    'How many years of professional software engineering experience do you have?',
  ])('"%s" is left', (question) => {
    expect(text(question)).toBeNull();
  });

  it('counts the months worked once, also when jobs overlap', () => {
    const job = (start: string | null, end: string | null) => ({
      company: 'Example Ltd',
      title: 'Developer',
      location: null,
      description: null,
      start,
      end,
      current: end === null && start !== null,
    });
    expect(text(total)).toBe('6');
    expect(text(total, { work: [job('2022-01', '2023-12'), job('2022-06', '2023-12')] })).toBe('2');
    expect(text(total, { work: [job('2025-01', null), job('2015-01', '2015-12')] })).toBe('2');
    expect(text(total, { work: [job('2022-01', '2023-12'), job(null, '2020-01')] })).toBeNull();
    expect(text(total, { work: [] })).toBeNull();
    const intern = { ...job('2022-01', '2023-12'), title: 'Engineering Intern' };
    const without = 'How many years of professional experience (not including internships)?';
    expect(text(without, { work: [intern] })).toBeNull();
  });

  it.each<[string[], number | null]>([
    [['Less than 2 years', '2–4 years', '5–7 years', '8–10 years', '11+ years'], 2],
    [['0-1 years', '1-3 years', '3-5 years', '5-8 years', '8+ years'], 3],
    [['<1', '1-5', '>5'], 2],
    [['1-3', '3-4', '5-6', '6-7', '7+'], 3],
    [['Up to 5 years', 'More than 10 years'], null],
    [['Junior', 'Senior'], null],
  ])('6 years and 5 months among %j', (options, index) => {
    expect(pick(total, options)).toBe(index === null ? null : options[index]);
  });
});

describe('notice period and start date', () => {
  const notice = (noticePeriod: NonNullable<ProfileAnswers['work']>['noticePeriod']) =>
    work({ noticePeriod });
  it.each<[string, Changes, string | null]>([
    ['Notice period', {}, '1 month'],
    ['Notice period', notice('now'), 'None, I can start immediately'],
    ['Notice period', notice('two_weeks'), '2 weeks'],
    ['Notice period', notice('three_months_or_more'), '3 months or more'],
    ['Kündigungsfrist', {}, '1 Monat'],
    ['Préavis', {}, '1 mois'],
    ['When can you start?', {}, '1 month after an offer'],
    ['When can you start?', notice('now'), 'Immediately'],
    ['Earliest start date (MM/DD/YYYY)', {}, null],
    ['Frühestes Eintrittsdatum', {}, '1 Monat nach Zusage'],
    ['Earliest start date (DD/MM/YYYY)', notice('three_months_or_more'), null],
    ['Are you serving your notice period?', {}, null],
    ['Availability for an interview', {}, null],
    ['Start date of your last job', {}, null],
    ['When did you start programming?', {}, null],
    ['When can you start, and where?', {}, null],
    ['Current employer and notice period', {}, null],
    ['What is your notice period with your current employer (if any)?', {}, '1 month'],
    ['How many weeks of notice do you need to give?', notice('two_weeks'), '2'],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(text(question, changes)).toBe(answer);
  });

  it('notice and start in one text, where a visa must come first: the notice, then that it must', () => {
    const DE: Changes = { countries: ['DE'] };
    const inDE = (noticePeriod: NonNullable<ProfileAnswers['work']>['noticePeriod']) => ({
      ...DE,
      ...work({ ...SAM.work, noticePeriod }),
    });
    const visa = 'I would also need visa sponsorship before starting.';
    // iwoca, on Ashby.
    const iwoca = 'What is your notice period/availability to start a new role?';
    expect(text(iwoca, inDE('two_weeks'))).toBe(`2 weeks' notice. ${visa}`);
    expect(text(iwoca, inDE('one_week'))).toBe(`1 week's notice. ${visa}`);
    expect(text(iwoca, DE)).toBe(`1 month's notice. ${visa}`);
    expect(text(iwoca, inDE('three_months_or_more'))).toBe(`3 months' notice or more. ${visa}`);
    expect(text(iwoca, inDE('now'))).toBe(`No notice period. ${visa}`);
    expect(ask(DE, fieldOf(iwoca, 'long_text'))).toBe(`1 month's notice. ${visa}`);
    expect(text('Kündigungsfrist / frühestmöglicher Eintrittstermin', DE)).toBe(
      'Kündigungsfrist: 1 Monat. Vor dem Start bräuchte ich außerdem ein Visum mit Sponsoring.',
    );
    // Free to start there: the notice alone, as before.
    expect(text(iwoca)).toBe('1 month');
    // Allowed now, a visa later: "before starting" would not be so.
    expect(text(iwoca, ON_A_VISA)).toBeNull();
    // Nothing said about the country, no country, or two that differ.
    expect(text(iwoca, { countries: ['FR'] })).toBeNull();
    expect(text(iwoca, { countries: [] })).toBeNull();
    expect(text(iwoca, { countries: ['GB', 'DE'] })).toBeNull();
    // Only the start: no notice to tell.
    expect(text('When can you start?', DE)).toBeNull();
    // A day, a list or a count would say when, which nobody knows.
    expect(ask(DE, fieldOf(iwoca, 'date'))).toBeNull();
    expect(pick(iwoca, ['Immediately', '2 weeks', '1 month', 'More than 1 month'], DE)).toBeNull();
    expect(text('In how many weeks can you join (notice period)?', DE)).toBeNull();
  });

  it('as a date, the first working day after the notice', () => {
    const date = (changes: Changes) => ask(changes, fieldOf('Earliest start date', 'date'));
    expect(date({})).toEqual({ date: '2027-01-11' });
    expect(date(notice('one_week'))).toEqual({ date: '2026-12-18' });
    // 11 February 2027 is a Thursday; 31 December and a month end in February.
    expect(date(notice('two_months'))).toEqual({ date: '2027-02-11' });
    expect(date(notice('three_months_or_more'))).toBeNull();
    const field = fieldOf('Earliest start date', 'date');
    const onTheLast = answerFor(field, [], planFor({}), new Date(2027, 0, 31));
    expect(short(onTheLast?.answer)).toEqual({ date: '2027-03-01' });
  });

  // Keyloop, on Lever; adjoe, on Ashby; the rest made up.
  const keyloop = [
    'Available immediately',
    '2 weeks',
    '1 month',
    '2-3 months',
    'More than 3 months',
  ];
  const adjoe = ['Immediately Available', '2 Weeks', '1 Month', '3 Months', 'More than 3 Months'];
  it.each<[Changes, string[], number | null]>([
    [{}, keyloop, 2],
    [notice('now'), keyloop, 0],
    [notice('one_week'), keyloop, null],
    [notice('two_months'), keyloop, 3],
    [notice('three_months_or_more'), keyloop, null],
    [{}, adjoe, 2],
    [notice('two_months'), adjoe, null],
    [notice('three_months_or_more'), adjoe, null],
    [notice('three_months_or_more'), ['1 month', '2 months', '3 months or more'], 2],
    [{}, ['Less than 1 month', '1-2 months', '3+ months'], 1],
    [notice('two_weeks'), ['Less than 1 month', '1-2 months', '3+ months'], 0],
    [{}, ['0-15 days', '30 days', '60 days', '90 days'], 1],
    [{}, ['Immediately', 'Within 1 month', 'Within 3 months'], 1],
    [notice('now'), ['Immediately', 'Within 1 month', 'Within 3 months'], 0],
    [{}, ['15 days or less', '30 days or less', '60 days'], 1],
    // Three months, or more?
    [notice('three_months_or_more'), ['Immediately', 'Within 1 month', 'Within 3 months'], null],
    [notice('three_months_or_more'), ['30 days', '60 days', '90 days'], null],
    [notice('three_months_or_more'), ['1-2 months', 'Over 2 months'], 1],
    [{}, ['1 month', '4 weeks'], null],
    [{}, ['Short', 'Long'], null],
  ])('%j among %j', (changes, options, index) => {
    const want = index === null ? null : options[index];
    expect(pick('What is your notice period?', options, changes)).toBe(want);
  });
});

describe('about the user', () => {
  it.each<[string, Changes, string | null]>([
    ['Are you at least 18 years old?', {}, 'Yes'],
    ['Are you under 18?', {}, 'No'],
    ['Are you at least 21 years old?', {}, null],
    ['Do you have 18 years of experience?', {}, null],
    ['Do you hold an active security clearance?', {}, 'No'],
    ['Do you hold a security clearance?', { answers: { background: { clearance: true } } }, 'Yes'],
    ['Do you hold a TS/SCI clearance?', { answers: { background: { clearance: true } } }, null],
    ['Do you hold, or are you eligible to obtain, a security clearance?', {}, null],
    ['Are you willing to obtain a security clearance?', {}, null],
    ['Do you need any adjustments for the interview?', {}, 'No'],
    ['Do you need accommodations to perform the essential functions of the job?', {}, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(yesNo(question, changes)).toBe(answer);
  });

  // Yes/No options in the order the sites show them: Greenhouse's, Ashby's and Workable's own lists.
  const EEO_RACE = [
    'Hispanic or Latino',
    'White (Not Hispanic or Latino)',
    'Black or African American (Not Hispanic or Latino)',
    'Asian (Not Hispanic or Latino)',
    'Two or More Races (Not Hispanic or Latino)',
    'Decline to self-identify',
  ];
  const VETERAN = [
    'I identify as one or more of the classifications of protected veteran listed above',
    'I am not a protected veteran',
    'I decline to self-identify for protected veteran status',
  ];
  const DISABILITY = [
    'Yes, I have a disability, or have had one in the past',
    'No, I do not have a disability and have not had one in the past',
    'I do not want to answer',
  ];
  const GENDER = ['Male', 'Female', 'Non-binary', 'Prefer not to say'];
  it.each<[string, string[], ProfileAnswers['voluntary'], number | null]>([
    ['Gender', GENDER, { gender: 'woman' }, 1],
    ['Gender', GENDER, { gender: 'man' }, 0],
    ['Gender', GENDER, { gender: 'non_binary' }, 2],
    ['Gender', GENDER, { gender: 'prefer_not' }, 3],
    ['Gender', GENDER, { gender: 'other' }, null],
    ['Gender', GENDER, {}, null],
    ['Gender', ['Woman', 'Man'], { gender: 'man' }, 1],
    ['Gender', ['Male', 'Female'], { gender: 'non_binary' }, null],
    ['Voluntary Self-Identification of Gender', GENDER, { gender: 'prefer_not' }, 3],
    [
      'Voluntary Self-Identification of Gender',
      GENDER,
      { gender: 'woman' },
      GENDER.indexOf('Female'),
    ],
    ['Voluntary Self-Identification of Race/Ethnicity', EEO_RACE, { ethnicity: 'prefer_not' }, 5],
    [
      'Voluntary Self-Identification of Sexual Orientation',
      ['Heterosexual', 'Gay or lesbian', "I don't wish to answer"],
      { orientation: 'prefer_not' },
      2,
    ],
    ['Gender', ['Male', 'Female', 'None of the above'], { gender: 'prefer_not' }, null],
    ['Gender', ['Male', 'Female', 'Unsure', 'Other'], { gender: 'prefer_not' }, null],
    ['Geschlecht', ['männlich', 'weiblich', 'divers', 'keine Angabe'], { gender: 'woman' }, 1],
    ['Geschlecht', ['männlich', 'weiblich', 'keine Angabe'], { gender: 'prefer_not' }, 2],
    ['Sex assigned at birth', ['Male', 'Female'], { gender: 'woman' }, null],
    ['Describe the gender pay gap', ['Male', 'Female'], { gender: 'woman' }, null],
    ['What are your pronouns?', ['He/Him', 'She/Her', 'They/Them'], { pronouns: 'she/her' }, 1],
    ['What are your pronouns?', ['She/Her', 'She/They'], { pronouns: 'she/they' }, 1],
    ['What are your pronouns?', ['He/Him', 'She/Her', 'Other'], { pronouns: 'xe/xem' }, null],
    ['Race', EEO_RACE, { ethnicity: 'white', hispanicOrLatino: 'no' }, 1],
    ['Race', EEO_RACE, { ethnicity: 'white' }, null],
    ['Race', EEO_RACE, { ethnicity: 'white', hispanicOrLatino: 'yes' }, null],
    [
      'Race',
      ['White', 'Latino or Hispanic'],
      { ethnicity: 'white', hispanicOrLatino: 'yes' },
      null,
    ],
    ['Race', EEO_RACE, { ethnicity: 'south_asian', hispanicOrLatino: 'no' }, 3],
    ['Race', EEO_RACE, { ethnicity: 'hispanic_or_latino' }, 0],
    ['Race', EEO_RACE, { ethnicity: 'middle_eastern_or_north_african' }, null],
    ['Race', EEO_RACE, { ethnicity: 'prefer_not' }, 5],
    ['Ethnicity', ['Caucasian', 'Asian', 'Other'], { ethnicity: 'east_asian' }, 1],
    ['Ethnicity', ['East Asian', 'South Asian', 'Asian'], { ethnicity: 'east_asian' }, 0],
    ['Ethnicity', ['White and Asian', 'White British', 'Asian'], { ethnicity: 'white' }, null],
    ['Are you Hispanic/Latino?', ['Yes', 'No'], { hispanicOrLatino: 'no' }, 1],
    ['Are you Hispanic/Latino?', ['Yes', 'No'], { ethnicity: 'white' }, null],
    ['Veteran Status', VETERAN, { veteran: 'no' }, 1],
    // A veteran, but a "protected" one? Only they know.
    ['Veteran Status', VETERAN, { veteran: 'yes' }, null],
    ['Veteran Status', VETERAN, { veteran: 'prefer_not' }, 2],
    ['Are you a veteran?', ['Yes', 'No'], { veteran: 'yes' }, 0],
    [
      'Are you a veteran or active member of the Armed Forces?',
      ['Yes', 'No'],
      { veteran: 'no' },
      null,
    ],
    ['Disability Status', DISABILITY, { disability: 'no' }, 1],
    ['Disability Status', DISABILITY, { disability: 'yes' }, 0],
    ['Disability Status', DISABILITY, { disability: 'prefer_not' }, 2],
    ['Do you have a disability or a long-term illness?', ['Yes', 'No'], { disability: 'no' }, null],
    ['Do you identify as transgender?', ['Yes', 'No'], { transgender: 'prefer_not' }, null],
    ['Do you identify as transgender?', ['Yes', 'No'], { transgender: 'no' }, 1],
    ['Sexual orientation', ['Gay', 'Lesbian', 'Straight'], { orientation: 'heterosexual' }, 2],
    [
      'Sexual orientation',
      ['Gay', 'Lesbian'],
      { orientation: 'gay_or_lesbian', gender: 'woman' },
      1,
    ],
    ['Sexual orientation', ['Gay', 'Lesbian'], { orientation: 'gay_or_lesbian' }, null],
    ['Are you married?', ['Yes', 'No', 'Prefer not to say'], { maritalStatus: 'divorced' }, 1],
    ['Do you have experience with race conditions?', ['Yes', 'No'], { ethnicity: 'white' }, null],
    ['Which of these communities are you in?', ['Veteran', 'Parent'], { veteran: 'yes' }, null],
  ])('"%s" %j %j', (question, options, answers, index) => {
    const want = index === null ? null : options[index];
    expect(pick(question, options, voluntary(answers))).toBe(want);
  });

  it('the site’s own name for a field is enough, whatever the label says', () => {
    const options = ['Homme', 'Femme', 'Je préfère ne pas répondre'];
    const field = fieldOf('Genre', 'choice', options, { meaning: 'gender' });
    expect(ask({}, field)).toEqual(['Je préfère ne pas répondre']);
    expect(ask(voluntary({ gender: 'woman' }), field)).toEqual(['Femme']);
  });

  it('a date of birth is written the way the form asks', () => {
    const born = voluntary({ dateOfBirth: '1990-01-31' });
    expect(text('Date of birth', born)).toBe('31 January 1990');
    expect(text('Date of birth (DD/MM/YYYY)', born)).toBe('31/01/1990');
    expect(ask(born, fieldOf('Date of birth', 'date'))).toEqual({ date: '1990-01-31' });
    expect(text('Date of birth')).toBeNull();
  });
});

describe('jobs and schools', () => {
  const row = (
    list: 'work' | 'education',
    index: number,
    meaning: Meaning,
    kind: Field['kind'] = 'text',
    options: string[] = [],
    changes: Changes = {},
  ) => ask(changes, fieldOf('Label', kind, options, { meaning, row: { list, index } }));

  it('fill the form’s rows in order', () => {
    expect(row('work', 0, 'job_company')).toBe('Example Software Ltd');
    expect(row('work', 1, 'job_title')).toBe('Junior Developer');
    expect(row('work', 1, 'job_location')).toBe('Leeds, UK');
    expect(row('work', 2, 'job_company')).toBeNull();
    expect(row('education', 0, 'school')).toBe('University of Example');
    expect(row('education', 1, 'school')).toBeNull();
    expect(rowCounts(planFor({}))).toEqual({ work: 2, education: 1 });
  });

  it('dates, months and years', () => {
    expect(row('work', 1, 'start_date', 'date')).toEqual({ date: '2020-07-01' });
    expect(row('work', 1, 'start_date')).toBe('07/2020');
    expect(row('work', 1, 'end_month', 'choice', ['January', 'February', 'March'])).toEqual([
      'February',
    ]);
    expect(row('work', 1, 'end_month', 'choice', ['janvier', 'février', 'mars'])).toEqual([
      'février',
    ]);
    expect(row('work', 1, 'end_month', 'choice', ['01', '02', '03'])).toEqual(['02']);
    expect(row('work', 1, 'end_month', 'choice', ['Jan', 'Feb', 'Mar'])).toEqual(['Feb']);
    expect(row('work', 1, 'end_year', 'choice', ['2023', '2022', '2021'])).toEqual(['2022']);
    expect(row('work', 1, 'start_year', 'number')).toBe('2020');
    // A list of months not opened yet: the site knows their order, so a date is enough.
    expect(row('work', 1, 'end_month', 'choice')).toEqual({ date: '2022-02-01' });
    expect(row('work', 0, 'end_date', 'date')).toBeNull();
    expect(row('work', 0, 'end_year')).toBeNull();
  });

  it('still there: ticked for the current job, not for one that ended', () => {
    expect(row('work', 0, 'is_current', 'yes_no')).toEqual({ checked: true });
    expect(row('work', 1, 'is_current', 'yes_no')).toEqual({ checked: false });
    expect(row('work', 0, 'is_current', 'yes_no', ['Yes', 'No'])).toEqual(['Yes']);
    const ended = { ...planFor({}).workHistory.work[1]!, end: null };
    expect(row('work', 0, 'is_current', 'yes_no', [], { work: [ended] })).toBeNull();
  });

  // Greenhouse's usual list.
  const DEGREES = [
    'High School',
    "Associate's Degree",
    "Bachelor's Degree",
    "Master's Degree",
    'Master of Business Administration (M.B.A.)',
    'Juris Doctor (J.D.)',
    'Doctor of Medicine (M.D.)',
    'Doctor of Philosophy (Ph.D.)',
    "Engineer's Degree",
    'Other',
  ];
  it.each<[string, string[], number | null]>([
    ['Bachelor of Science', DEGREES, 2],
    ['BSc (Hons) Computing', DEGREES, 2],
    ['B.Eng.', DEGREES, 2],
    ['MSc', DEGREES, 3],
    ['M.Sc. in Physics', DEGREES, 3],
    ['MBA', DEGREES, 4],
    ['PhD', DEGREES, 7],
    ['Dr. rer. nat.', DEGREES, 7],
    ['Master of Arts', ['Bachelor of Arts', 'Master of Science', 'Master of Arts'], 2],
    ['BSc', ['Bachelor of Arts (BA)', 'Bachelor of Science (BSc)'], 1],
    ['BEng', ['Bachelor of Arts', 'Bachelor of Science'], null],
    ['Diploma', DEGREES, null],
    ['Nanodegree', DEGREES, null],
    ['Bachelor and Master of Engineering', DEGREES, null],
  ])('%s in the list of degrees', (degree, options, index) => {
    const education = [{ ...planFor({}).workHistory.education[0]!, degree }];
    const want = index === null ? null : [options[index]];
    expect(row('education', 0, 'degree', 'choice', options, { education })).toEqual(want);
  });

  it('a school is taken by its name, and typed where the form searches', () => {
    const schools = ['Example University', 'University of Example', 'University of Example North'];
    expect(row('education', 0, 'school', 'choice', schools)).toEqual(['University of Example']);
    expect(row('education', 0, 'school', 'choice', ['Other'])).toBeNull();
    expect(row('education', 0, 'school', 'choice')).toBe('University of Example');
  });

  it('the highest degree is one that is finished', () => {
    const levels = ["Bachelor's Degree", "Master's Degree", 'PhD'];
    const bachelor = planFor({}).workHistory.education[0]!;
    const master = { ...bachelor, degree: 'MSc', start: '2025-09', end: '2027-06' };
    const question = 'What is the highest level of education you have completed?';
    expect(pick(question, levels, { education: [master, bachelor] })).toBe(levels[0]);
    const done = { ...master, start: '2020-09', end: '2021-06' };
    expect(pick(question, levels, { education: [bachelor, done] })).toBe(levels[1]);
    const odd = { ...bachelor, degree: 'Diplom' };
    expect(pick(question, levels, { education: [bachelor, odd] })).toBeNull();
    expect(pick(question, levels, { education: [{ ...bachelor, end: null }] })).toBeNull();
  });

  it('the current job, or the last one when the form says so', () => {
    const former = planFor({}).workHistory.work[1]!;
    const oneEnded = { work: [former] };
    expect(text('Current employer')).toBe('Example Software Ltd');
    expect(text('Current company', {}, { meaning: 'current_company' })).toBe(
      'Example Software Ltd',
    );
    expect(text('Current employer', oneEnded)).toBeNull();
    expect(text('Current or most recent employer', oneEnded)).toBe('Sample Systems');
    expect(yesNo('Are you currently employed?')).toBe('Yes');
    expect(yesNo('Are you currently employed?', oneEnded)).toBeNull();
    const two = {
      work: [planFor({}).workHistory.work[0]!, { ...former, end: null, current: true }],
    };
    expect(text('Current job title', two)).toBeNull();
    expect(text('Why are you leaving your current company?')).toBeNull();
  });

  it('"current or previous" is the one current job, or else the last one ended; several current jobs, or one with no end, are left', () => {
    // Stripe, on Greenhouse (Frontend Engineer, Payments & Risk, 8289422).
    const employer = 'Who is your current or previous employer?';
    const title = 'What is your current or previous job title?';
    const now = planFor({}).workHistory.work[0]!;
    const former = planFor({}).workHistory.work[1]!;
    expect(text(employer)).toBe('Example Software Ltd');
    expect(text(title)).toBe('Software Engineer');
    expect(text(employer, { work: [former] })).toBe('Sample Systems');
    expect(text(title, { work: [former] })).toBe('Junior Developer');
    // Which of two they would name, or whether a job with no end is still theirs, is for them to say.
    const twoNow = { work: [now, { ...former, end: null, current: true }] };
    const noEnd = { work: [{ ...now, current: false }, former] };
    for (const changes of [twoNow, noEnd]) {
      expect(text(employer, changes)).toBeNull();
      expect(text(title, changes)).toBeNull();
    }
    // About another company, or another time: Stripe, Quantinuum (Lever), Plane and 1Password (Ashby).
    const stripe = { company: 'Stripe' };
    const before = 'Have you ever been employed by Stripe or a Stripe affiliate?';
    expect(pick(before, ['Yes', 'No'], stripe)).toBeNull();
    expect(
      text('What is your reason for leaving your current or most recent 3 employers?'),
    ).toBeNull();
    expect(
      text(
        'If available immediately, what was your last working day in the previous organisation?',
      ),
    ).toBeNull();
    expect(
      pick('Size of company you have worked for most recently', ['>100', '101-999', '5000+']),
    ).toBeNull();
  });
});

describe('"us" the company and "US" the country', () => {
  it.each<[string, string[]]>([
    ['HOW DID YOU HEAR ABOUT US? Please select one.', []],
    ['How did you hear about US?', []],
    ['Tell us About Us, in your words', []],
    ['HOW DID YOU HEAR ABOUT US?', []],
    ['What do you know about US tax law?', ['US']],
    ['Are you authorized to work in the US?', ['US']],
    ['Do you have a US work permit?', ['US']],
  ])('"%s" names %j', (question, countries) => {
    const [first] = asksOf(fieldOf(question), [], planFor({}), TODAY);
    expect(first?.named.map(({ code }) => code)).toEqual(countries);
  });
});

describe('answers the user kept', () => {
  it('one kept for this job wins over the profile; one for all jobs does not', () => {
    const question = 'What are your salary expectations?';
    expect(text(question, { job: { [question]: '70k' } })).toBe('70k');
    expect(text(question, { saved: { [question]: '70k' } })).toBe('65000 GBP per year');
    const field = fieldOf('What are your SALARY expectations? *');
    const found = answerFor(field, [], planFor({ job: { [question]: '70k' } }), TODAY);
    expect(found?.source).toBe('job');
  });

  it('a choice takes a kept answer only when the list has it', () => {
    const question = 'Which languages do you speak?';
    const spoken = (options: string[], answer: string, kind: Field['kind'] = 'choice') =>
      ask({ saved: { [question]: answer } }, fieldOf(question, kind, options));
    expect(spoken(['English', 'Other'], 'english')).toEqual(['English']);
    expect(spoken(['German', 'Other'], 'English')).toBeNull();
    expect(spoken(['English', 'German', 'Other'], 'English\nGerman', 'multi_choice')).toEqual([
      'English',
      'German',
    ]);
    expect(spoken(['English', 'Other'], 'English\nGerman', 'multi_choice')).toBeNull();
    expect(text(question)).toBeNull();
  });

  it('how they heard of a job is kept for that job only', () => {
    const question = 'How did you hear about us?';
    const list = fieldOf(question, 'choice', ['LinkedIn', 'Other']);
    expect(ask({ job: { [question]: 'LinkedIn' } }, list)).toEqual(['LinkedIn']);
    expect(ask({ saved: { [question]: 'LinkedIn' } }, list)).toBeNull();
  });

  it('an answer for this job that the list does not have is not replaced by a guess', () => {
    const question = 'Are you willing to relocate?';
    const changes = { job: { [question]: 'Maybe' } };
    expect(yesNo(question, changes)).toBeNull();
  });

  it('numbers and dates are kept ones only when they are numbers and dates', () => {
    const kept = (kind: Field['kind'], answer: string) =>
      ask({ job: { Figure: answer } }, fieldOf('Figure', kind));
    expect(kept('number', '12,500')).toBe('12500');
    expect(kept('number', 'about 12')).toBeNull();
    expect(kept('date', '2027-02-01')).toEqual({ date: '2027-02-01' });
    expect(kept('date', 'next month')).toBeNull();
  });

  it.each<[string, string]>([
    // The same words about another job.
    ['Do you live within commuting distance of the job location?', 'Yes'],
    ['Are you authorized to work in the country where this job is located?', 'Yes'],
    ['Will you now or in the future require visa sponsorship?', 'No'],
    ['Are you able to work from the office three days a week?', 'Yes'],
    ['Why do you want to work for us?', 'I like robots'],
    ['Have you previously been employed by this company?', 'No'],
    ['Do you have any relatives who work here?', 'No'],
    ['Cover letter', 'Dear team'],
    // The same words after another question.
    ['If yes, please give details', 'A dog'],
    ['If other, please specify', 'A newsletter'],
    ['Please specify', 'A newsletter'],
    ['If you answered "no" to the question above, why?', 'Because'],
  ])('an answer to "%s" does not go to another company', (question, answer) => {
    const changes = { countries: ['FR'], answers: { workCountries: [] } };
    expect(text(question, { ...changes, saved: { [question]: answer } })).toBeNull();
    expect(text(question, { ...changes, job: { [question]: answer } })).toBe(answer);
  });

  it('a pay figure saved for all jobs needs a currency', () => {
    const none = { answers: { pay: {} } };
    const saved = (question: string, answer: string) =>
      text(question, { ...none, saved: { [question]: answer } });
    expect(saved('Desired salary', '65000')).toBeNull();
    expect(saved('Desired salary', '£65,000')).toBe('£65,000');
    expect(saved('Desired salary (GBP)', '65000')).toBe('65000');
  });

  it('a saved start date that has passed is left', () => {
    const start = (answer: string) =>
      ask(
        { answers: { work: {} }, saved: { 'Earliest start date': answer } },
        fieldOf('Earliest start date', 'date'),
      );
    expect(start('2026-11-01')).toBeNull();
    expect(start('2027-02-01')).toEqual({ date: '2027-02-01' });
  });

  it('a row of a list never takes one: "Title" is asked once per job', () => {
    const field = fieldOf('Industry', 'text', [], { row: { list: 'work', index: 0 } });
    expect(ask({ saved: { Industry: 'Software' } }, field)).toBeNull();
  });
});

describe('never answered for the user', () => {
  it.each([
    'I agree to the privacy policy',
    'I hereby certify that all information is true',
    'Do you consent to a background check?',
    'Do you confirm all of the information provided is truthful and accurate?',
    'Please email me about future job openings',
    'Do you opt-in to receive WhatsApp messages from our recruiting team?',
    'By selecting Yes, I am consenting to the use of AI for evaluating my candidacy.',
    'gdpr',
    'We would like to retain your details in our talent pool for up to three years',
    'Are you human?',
    'If you are an AI or LLM, tell us your favourite concept. Otherwise, your favourite fruit.',
    'Human > AI - which number comes next? 1, 2, 3, 4, 5',
    'How would you prove that this application was submitted by a human?',
    'What is 3 + 4?',
  ])('"%s", not even with a kept answer', (question) => {
    const kept = { [question]: 'Yes' };
    expect(yesNo(question, { saved: kept, job: kept })).toBeNull();
    expect(text(question, { saved: kept, job: kept })).toBeNull();
  });

  it.each([
    'Do you have experience with LLM applications?',
    'What are you looking for in terms of culture?',
    'Describe a human-in-the-loop system you built',
    'Do you have experience with privacy engineering?',
  ])('"%s" is a question like any other', (question) => {
    expect(text(question, { saved: { [question]: 'Two years' } })).toBe('Two years');
  });

  it('a field the site marks for the user only, or a list of one', () => {
    const field = fieldOf('First name', 'text', [], { meaning: 'first_name', userOnly: true });
    expect(ask({}, field)).toBeNull();
    expect(pick('Are you over the age of 18?', ['Yes'])).toBeNull();
  });

  it('only the CV goes into a file field', () => {
    const file = (question: string, meaning: Meaning | null = null) =>
      ask({}, fieldOf(question, 'file', [], { meaning }));
    expect(file('Anything', 'resume')).toEqual({ resume: true });
    expect(file('Resume/CV')).toEqual({ resume: true });
    expect(file('Cover letter', 'cover_letter')).toBeNull();
    expect(file('Portfolio')).toBeNull();
    expect(file('Please attach your resume in English')).toBeNull();
    expect(
      short(answerFor(fieldOf('CV', 'file'), [], { ...planFor({}), resume: null }, TODAY)?.answer),
    ).toBeNull();
  });
});

describe('needsOptions', () => {
  it('a choice whose list is not known yet, except where the site searches by typing', () => {
    const needs = (kind: Field['kind'], more: Partial<Field> = {}, options: string[] = []) =>
      needsOptions(fieldOf('Question', kind, options, more));
    expect(needs('choice')).toBe(true);
    expect(needs('multi_choice')).toBe(true);
    expect(needs('choice', {}, ['Yes', 'No'])).toBe(false);
    expect(needs('text')).toBe(false);
    expect(needs('yes_no')).toBe(false);
    expect(needs('choice', { userOnly: true })).toBe(false);
    expect(needs('choice', { meaning: 'school' })).toBe(false);
    expect(needs('choice', { meaning: 'location' })).toBe(false);
    expect(needs('choice', { meaning: 'degree' })).toBe(true);
    expect(needs('choice', { meaning: 'end_month' })).toBe(false);
  });

  it('a choice without its options gets no answer', () => {
    expect(ask({}, fieldOf('Gender', 'choice'))).toBeNull();
    expect(ask({ saved: { Colour: 'Red' } }, fieldOf('Colour', 'choice'))).toBeNull();
  });
});
