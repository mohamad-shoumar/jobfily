import { describe, expect, it } from 'vitest';
import {
  AVA,
  LEE,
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
} from './made-up';

/**
 * A wrong status is the worst mistake a form can carry, so these are the options and questions that
 * look like another one: a negation, a citizen and a permanent resident, one permit and another. The
 * wordings are made up, close to those of real forms.
 */

const US: Changes = { countries: ['US'] };
const PEOPLE = {
  SAM: {},
  US,
  DE: { countries: ['DE'] },
  AVA,
  AVA_ABROAD: { ...AVA, countries: ['DE'] },
  RAVI,
  RAVI_IN_US: { ...RAVI, countries: ['US'] },
  RAVI_IN_GB: { ...RAVI, countries: ['GB'] },
  LEE_IN_DE: { ...LEE, countries: ['DE'] },
  ON_A_VISA,
  US_CITIZEN,
  US_RESIDENT,
  /** Said nothing about where they may work. */
  SILENT: { countries: ['DE'], answers: { citizenships: [], workCountries: [] } },
} satisfies Record<string, Changes>;
type Who = keyof typeof PEOPLE;

const WORK_US = 'Are you legally authorized to work in the United States?';
const WORK_UK = 'Do you have the right to work in the UK?';
const WORK_DE = 'Are you legally authorized to work in Germany?';
const STATUS = 'What is your work authorization status?';
const RIGHT = 'What is your right to work status?';
const RIGHT_DE = 'What is your right to work status in Germany?';
const SPONSOR = 'Will you now or in the future require visa sponsorship?';

describe('the option that says the user’s right to work', () => {
  const uk = ['Yes, I have the right to work in the UK', 'No, I require sponsorship'];
  const us = ['Yes, I am authorized to work in the United States', 'No, I need sponsorship'];
  const passport = ['Yes, EU passport', 'Yes, work permit', 'No, I need sponsorship'];
  const eu = ['Yes, I am an EU citizen', 'Yes, I have a residence permit', 'No, I need a visa'];
  const german = ['EU citizen', 'Residence permit', 'No right to work'];
  const HUMANOID =
    'What is your work authorization status for the country where this role is based?';
  const humanoid = [
    'Authorized to work without employer sponsorship',
    'Authorized to work now, but will require employer sponsorship in the future (e.g. on a time‑limited visa)',
    'Not currently authorized to work and would require employer sponsorship to begin working',
  ];
  const own = [
    'I am a citizen of the country where the job is located',
    'I have work authorization but am not a citizen',
    'I do not have work authorization',
  ];
  it.each<[string, string[], Who, number | null]>([
    // "No," answers the question; it does not turn "I need sponsorship" around.
    [WORK_UK, uk, 'SAM', 0],
    [WORK_UK, uk, 'RAVI_IN_GB', null],
    [WORK_US, us, 'AVA', 0],
    [WORK_US, us, 'US', 1],
    [WORK_US, ['Yes - I am authorized', 'No - I need visa sponsorship'], 'AVA', 0],
    [WORK_US, ['Yes I have work authorization', 'No I need sponsorship'], 'AVA', 0],
    [WORK_US, ['Yes I have work authorization', 'No I need sponsorship'], 'US', 1],
    [WORK_US, ['Yes', 'No, I require sponsorship'], 'AVA', 0],
    [WORK_US, ['Yes', 'No, I would need sponsorship'], 'US', 1],
    ['Are you eligible to work in Germany?', passport, 'LEE_IN_DE', null],
    ['Are you eligible to work in Germany?', passport, 'RAVI', null],
    ['Are you eligible to work in Germany?', passport, 'DE', 2],
    [WORK_DE, eu, 'LEE_IN_DE', 0],
    [WORK_DE, eu, 'RAVI', null],
    // "No" without a comma is part of what the option says.
    [RIGHT_DE, german, 'LEE_IN_DE', 0],
    [RIGHT_DE, german, 'RAVI', null],
    [RIGHT_DE, german, 'DE', 2],
    [SPONSOR, ['No sponsorship needed', 'Sponsorship needed'], 'SAM', 0],
    [SPONSOR, ['No sponsorship needed', 'Sponsorship needed'], 'US', 1],
    [STATUS, own, 'RAVI', 1],
    [STATUS, own, 'AVA', 0],
    [STATUS, own, 'DE', 2],
  ])('"%s" %j %s', (question, options, who, index) => {
    expect(pick(question, options, PEOPLE[who])).toBe(index === null ? null : options[index]);
  });

  // Every way to say no, for someone who may work there.
  it.each([
    'I am not presently authorized to work in the US',
    'I am not yet authorized to work in the US',
    'I am no longer authorized to work in the US',
    'I cannot legally work in the US',
    'I am unable to legally work in the US',
    'I do not currently have the right to work',
    'I lack work authorization',
    'I have never been authorized to work in the US',
    'I have no work authorization',
    'Currently not work authorized',
    'Not authorized',
    'I am unlikely to be authorized to work in the US',
    'I was authorized to work in the US',
    'Seeking work authorization',
  ])('"%s" is not said for a citizen', (option) => {
    expect(pick(WORK_US, [option, 'I require sponsorship'], AVA)).toBeNull();
    expect(pick(STATUS, [option, 'I am not sure'], AVA)).toBeNull();
  });

  it.each<[string[], Who, number | null]>([
    // Citizens, and what only looks like one.
    [['Non-citizen requiring sponsorship', 'Authorized to work for any employer'], 'AVA', 1],
    [['Non-citizen requiring sponsorship', 'Authorized to work for any employer'], 'US', 0],
    [['Not a permanent resident', 'Require sponsorship'], 'US_RESIDENT', null],
    [
      ['Neither citizen nor permanent resident', 'Authorized to work for any employer'],
      'US_RESIDENT',
      null,
    ],
    [['Married to a US citizen', 'Require sponsorship'], 'AVA', null],
    [['Former US citizen', 'Require sponsorship'], 'AVA', null],
    [['Permanent resident', 'Work visa', 'Other'], 'AVA', null],
    [['Permanent resident', 'Work visa', 'Other'], 'US_RESIDENT', null],
    [['Permanent Resident (Green Card)', 'H-1B', 'Other'], 'AVA', null],
    [['Canadian Citizen (TN eligible)', 'Permanent Resident', 'Need sponsorship'], 'AVA', null],
    [['U.S. Citizen or Permanent Resident', 'Visa holder', 'Require sponsorship'], 'AVA', 0],
    [['U.S. Citizen or Permanent Resident', 'Visa holder', 'Require sponsorship'], 'US', 2],
    [
      ['U.S. Citizen or Permanent Resident', 'Visa holder', 'Require sponsorship'],
      'US_RESIDENT',
      null,
    ],
    [['EU/EEA citizen', 'Valid work permit', 'Need sponsorship'], 'AVA', null],
    [['I am not a US citizen', 'I am a US citizen'], 'AVA', 1],
    [['I am not a US citizen', 'I am a US citizen'], 'US', 0],
    [['Citizen of another country, require sponsorship', 'Citizen'], 'AVA', 1],
    // A way to be allowed that the user did not name.
    [
      ['US Citizen/Green card', 'EAD (no sponsorship needed)', 'Need sponsorship'],
      'US_RESIDENT',
      null,
    ],
    [
      ['US Citizen', 'Authorized through spouse, no sponsorship required', 'Require sponsorship'],
      'US_RESIDENT',
      null,
    ],
    [
      ['US Citizen', 'OPT - no sponsorship required for now', 'Require sponsorship'],
      'US_RESIDENT',
      null,
    ],
    [
      ['Authorized to work for any employer (refugee)', 'US Citizen', 'Require sponsorship'],
      'US_RESIDENT',
      null,
    ],
    [['Authorized to work in the US', 'Not authorized to work in the US'], 'US_RESIDENT', 0],
    [['Authorized to work in the US', 'Not authorized to work in the US'], 'US', 1],
    // Two that are true: which one is for the user to say.
    [['Not authorized to work', 'Require sponsorship'], 'US', null],
    [['Citizen', 'Need sponsorship', 'Valid visa'], 'ON_A_VISA', null],
    [['Citizen', 'Permanent resident', 'Do not require sponsorship'], 'AVA', null],
    [['Full right to work', 'Right to work with conditions', 'No right to work'], 'US', 2],
    [['Yes', 'No'], 'AVA', null],
  ])('a work status in the US: %j %s', (options, who, index) => {
    const asked = 'What is your work authorization status in the United States?';
    expect(pick(asked, options, PEOPLE[who])).toBe(index === null ? null : options[index]);
  });

  it.each<[string, string[], Who, number | null]>([
    // British, so no EU citizen.
    [RIGHT, ['EU citizen', 'Skilled Worker visa', 'Require sponsorship'], 'SAM', null],
    [RIGHT, ['Permanent resident', 'Work visa', 'Other'], 'SAM', null],
    [RIGHT, ['British/Irish citizen', 'Settled status', 'No right to work'], 'SAM', 0],
    [RIGHT, ['British or Irish citizen', 'Settled status', 'No right to work'], 'SAM', 0],
    [RIGHT, ['Citizen', 'Indefinite leave to remain', 'Other'], 'SAM', 0],
    [
      RIGHT_DE,
      ['German citizen', 'EU citizen', 'Blue Card', 'Require sponsorship'],
      'LEE_IN_DE',
      1,
    ],
    [RIGHT_DE, ['EU citizen', 'Non-EU citizen with work permit'], 'SAM', null],
    [SPONSOR, ["No, I don't", 'Yes, I do', 'I need to discuss this'], 'US', 1],
    [SPONSOR, ["No, I don't", 'Yes, I do', 'I need to discuss this'], 'SAM', 0],
    [SPONSOR, ['I will need sponsorship', 'I will not need sponsorship'], 'SAM', 1],
    [SPONSOR, ["I won't require sponsorship", 'I will require sponsorship'], 'US', 1],
    [SPONSOR, ['I will never require sponsorship', 'I require sponsorship now'], 'US', 1],
    [SPONSOR, ['Yes', 'No, I am a citizen', 'No, I have a permanent visa'], 'SAM', 1],
    [SPONSOR, ['Yes', 'No, I am a US citizen', 'No, I have a Green Card'], 'US_RESIDENT', null],
    [SPONSOR, ['Yes', 'No', 'Not sure'], 'US', 0],
    [SPONSOR, ['Yes, I need to transfer my visa', 'No'], 'US', null],
    // Allowed now, but not later: the second says it all, and the first is true too.
    [
      SPONSOR,
      ['Yes - I will need sponsorship', 'Yes - but only in the future', 'No'],
      'ON_A_VISA',
      null,
    ],
    [
      SPONSOR,
      [
        'Authorized to work now, sponsorship required in future',
        'I require sponsorship now',
        'No sponsorship required',
      ],
      'ON_A_VISA',
      null,
    ],
    [
      WORK_US,
      ['Yes, for any employer', 'Yes, for my current employer only', 'No'],
      'ON_A_VISA',
      null,
    ],
    [WORK_US, ['Yes, for any employer', 'Yes, for my current employer only', 'No'], 'AVA', 0],
    [WORK_US, ['Yes, permanently', 'Yes, temporarily', 'No'], 'US_RESIDENT', null],
    [WORK_US, ['Yes, permanently', 'Yes, temporarily', 'No'], 'US', 2],
    [WORK_US, ['No, but I could be with sponsorship', 'Yes'], 'US', null],
    [WORK_US, ['Yes', 'No, but I am eligible for TN', 'No'], 'US', null],
    [WORK_US, ['Yes', 'No', 'My authorization has expired'], 'US', null],
    [WORK_US, ['I will be authorized to work in January', 'I require sponsorship'], 'US', null],
    [
      SPONSOR,
      ['Will not need sponsorship for 12 months', 'Will need sponsorship'],
      'ON_A_VISA',
      null,
    ],
    [SPONSOR, ['Yes, I do require', 'No, I do not require'], 'US', 0],
    [SPONSOR, ['Yes', 'No', 'N/A'], 'SAM', 1],
    ['Work authorization', ['Yes', 'No'], 'SAM', 0],
    [WORK_US, ['Yes, with sponsorship', 'No, not without sponsorship'], 'US', null],
    // Humanoid, on Ashby: "to begin working" is now.
    [HUMANOID, humanoid, 'SAM', 0],
    [HUMANOID, humanoid, 'ON_A_VISA', 1],
    [HUMANOID, humanoid, 'US', 2],
    [HUMANOID, humanoid, 'SILENT', null],
    [HUMANOID, ['Authorized to work', 'Would require sponsorship to start working'], 'US', 1],
    [HUMANOID, ['Authorized to work', 'Would require sponsorship to begin work'], 'DE', 1],
  ])('"%s" %j %s', (question, options, who, index) => {
    expect(pick(question, options, PEOPLE[who])).toBe(index === null ? null : options[index]);
  });
});

describe('yes or no about the right to work', () => {
  const US_NEED = 'Do you need authorization to work in the United States?';
  const NO_VISA_US = 'Can you work in the US without needing a visa?';
  const NO_PERMIT_DE = 'Can you work in Germany without needing a work permit?';
  it.each<[string, Who, string | null]>([
    // To need permission is not to have it.
    [US_NEED, 'US', 'Yes'],
    [US_NEED, 'AVA', 'No'],
    [US_NEED, 'RAVI_IN_US', 'Yes'],
    [US_NEED, 'US_RESIDENT', null],
    ['Do you require work authorization?', 'AVA', 'No'],
    ['Do you require work authorization?', 'US', 'Yes'],
    ['Do you need permission to work in Germany?', 'LEE_IN_DE', 'No'],
    ['Do you require a work permit or work authorization for the UK?', 'SAM', 'No'],
    [NO_VISA_US, 'AVA', 'Yes'],
    [NO_VISA_US, 'RAVI_IN_US', 'No'],
    [NO_PERMIT_DE, 'AVA_ABROAD', 'No'],
    [NO_PERMIT_DE, 'LEE_IN_DE', 'Yes'],
    [NO_PERMIT_DE, 'RAVI', null],
    ['Can you legally work in the US?', 'AVA', 'Yes'],
    ['Can you work in the US without sponsorship?', 'US_RESIDENT', 'Yes'],
    ['Can you work in our US office?', 'US', null],
    // Two questions, one answer.
    ['Are you authorized to work in the US and will you require sponsorship?', 'AVA', null],
    ['Are you authorized to work in the US and will you require sponsorship?', 'US', null],
    [
      'Are you authorized to work in the United States, and do you require sponsorship now or in the future?',
      'AVA',
      null,
    ],
    ['Are you authorized to work in the US? Do you require sponsorship?', 'RAVI', null],
    ['Are you authorized to work in the US? Do you require sponsorship?', 'AVA_ABROAD', null],
    ['Do you require visa sponsorship or relocation assistance?', 'SAM', null],
    ['Do you live in Germany or have the right to work in Germany?', 'SILENT', null],
    ['Are you a US citizen or do you need sponsorship?', 'AVA', null],
    // Where they live, not where the job is.
    ['Are you authorized to work in your country of residence?', 'DE', 'Yes'],
    ['Are you authorized to work in your country of residence?', 'RAVI_IN_US', 'Yes'],
    ['Are you authorized to work in your current location?', 'DE', 'Yes'],
    ['Are you eligible to work in the country you are based in?', 'RAVI_IN_US', 'Yes'],
    ['Do you require sponsorship to work in the country where you live?', 'SAM', 'No'],
    // For a job abroad a "No" reads as if they needed no visa there.
    ['Do you require sponsorship to work in the country where you live?', 'DE', null],
    // The profile says "now or later", not which.
    ['Do you currently need sponsorship?', 'ON_A_VISA', null],
    ['Do you need sponsorship now?', 'ON_A_VISA', null],
    ['Do you need sponsorship now?', 'US', 'Yes'],
    ['Do you need sponsorship now?', 'AVA', 'No'],
    ['Will you need sponsorship in the future?', 'ON_A_VISA', 'Yes'],
    ['Are you authorized to work in the US now and in the future?', 'ON_A_VISA', null],
    ['Are you authorized to work in the US now and in the future?', 'AVA', 'Yes'],
    ['Are you authorized to work in the US now and in the future?', 'US', 'No'],
    // A permit for Germany is none for the EU.
    ['Do you have the right to work in the EU?', 'RAVI', null],
    ['Do you have the right to work in the EU?', 'LEE_IN_DE', 'Yes'],
    ['Do you have the right to work in the EU?', 'DE', 'No'],
    // Other wordings.
    ['I will never require sponsorship', 'AVA', 'Yes'],
    ['Are you unable to work in the US without sponsorship?', 'US', null],
    ['Are you not authorized to work without sponsorship?', 'US', null],
    ['Is sponsorship required for you to work in Germany?', 'DE', 'Yes'],
    ['Will your employer require sponsorship?', 'SAM', null],
    ['Do you require sponsorship for a security clearance?', 'SAM', null],
    ['Are you allowed to work from home?', 'SAM', null],
    ['Are you legally allowed to work for other employers?', 'SAM', null],
    ['Are you authorized to work in a country other than the US?', 'SAM', null],
    ['Do you have a permanent right to work in the UK?', 'SAM', null],
    ['Are you a citizen of any country other than the US?', 'SAM', null],
    ['Are you a citizen of Germany and Ireland?', 'LEE_IN_DE', null],
    ['Are you an Irish or British citizen?', 'SAM', 'Yes'],
    ['Are you a former US citizen?', 'AVA', null],
    ['Are you a green card holder?', 'US', 'No'],
    ['Are you a green card holder?', 'AVA', 'No'],
    ['Are you a green card holder?', 'US_RESIDENT', null],
    ['Are you a U.S. person?', 'US_CITIZEN', 'Yes'],
    ['Are you a citizen?', 'SAM', null],
    ['Are you a citizen or permanent resident?', 'AVA', null],
    // Any passport will do, and where they live they may have a permit.
    ['Do you have a valid passport?', 'RAVI_IN_US', null],
    ['Are you currently on a visa?', 'RAVI_IN_US', null],
    ['Do you hold a Blue Card?', 'RAVI_IN_US', null],
    ['Do you have a valid work visa?', 'ON_A_VISA', null],
    ['Are you currently on a visa, or will you need sponsorship?', 'ON_A_VISA', 'Yes'],
    ['Are you currently on a visa, or will you need sponsorship?', 'RAVI', null],
    ['Are you eligible to work in the country you are applying from?', 'AVA_ABROAD', 'Yes'],
    ['Do you require sponsorship to continue to work for your current employer?', 'SAM', null],
    ['Please confirm that you are not authorized to work in the US', 'US', null],
    // Other ways to ask the same.
    ['Are you authorized to work in the US right now?', 'AVA', 'Yes'],
    ['Will you ever require visa sponsorship?', 'US', 'Yes'],
    ['Will you require sponsorship at any time in the future?', 'SAM', 'No'],
    ['Do you now require sponsorship to work in the UK, or will you in the future?', 'SAM', 'No'],
    ['Will you require the company to sponsor your visa?', 'US', 'Yes'],
    [
      'Will you now or in the future require the company to sponsor a visa or work permit in order to work in this location?',
      'US',
      'Yes',
    ],
    [
      'Will you now or in the future require the company to sponsor a visa or work permit in order to work in this location?',
      'AVA',
      'No',
    ],
    [
      'Will you now or in the future require the company to sponsor a visa or work permit in order to work in this location?',
      'LEE_IN_DE',
      'No',
    ],
    ['Do you require immigration support or sponsorship?', 'SAM', 'No'],
    ['Are you legally entitled to work in the country where you would be employed?', 'US', 'No'],
    ['Are you authorized to work in Berlin?', 'RAVI', 'Yes'],
    ['Are you authorized to work in Berlin?', 'RAVI_IN_US', null],
  ])('"%s" %s %s', (question, who, answer) => {
    expect(yesNo(question, PEOPLE[who])).toBe(answer);
  });

  it('"Which country" has no yes or no', () => {
    for (const question of [
      'In which country are you authorized to work?',
      'Which country are you authorised to work in?',
      'What countries are you eligible to work in?',
    ]) {
      expect(text(question)).not.toBe('Yes');
      expect(yesNo(question)).toBeNull();
    }
  });

  it('the countries they may work in, unless one needs a visa later', () => {
    const question = 'Which countries are you authorized to work in?';
    expect(text(question)).toBe('United Kingdom');
    expect(text(question, ON_A_VISA)).toBeNull();
    expect(text('Which countries are you not authorized to work in?')).toBeNull();
  });

  it('a lone box is ticked for a question, never for a statement', () => {
    const box = (question: string, changes: Changes) => ask(changes, fieldOf(question, 'yes_no'));
    expect(box('Do you require work authorization?', AVA)).toEqual({ checked: false });
    // To tick a statement is to sign it, in a way.
    expect(box('I do not require sponsorship', AVA)).toBeNull();
    expect(box('I am a US citizen', AVA)).toBeNull();
    expect(box("I'm authorized to work in the US", AVA)).toBeNull();
    expect(box('I am over 18 years old', {})).toBeNull();
    expect(box('I am willing to relocate', {})).toBeNull();
    expect(box('Are you over 18 years old?', {})).toEqual({ checked: true });
    expect(box('I am authorized to work in the US', AVA)).toBeNull();
  });
});

describe('the right to work, asked in words', () => {
  // iwoca, on Ashby.
  const STATUS_UK = 'What is your current VISA status or legal right to work in the UK?';
  const DETAILS_UK =
    'If you will require VISA sponsorship the UK, please provide details of when, and VISA type.';
  const uk = (authorized: boolean, needsSponsorship: boolean): Changes => ({
    countries: ['GB'],
    answers: {
      citizenships: ['IN'],
      workCountries: [{ country: 'GB', authorized, needsSponsorship }],
    },
  });
  const NEEDS_UK = uk(false, true);
  const NO_VISA = 'No visa. I would need sponsorship to work in the UK.';
  const FREE_UK = 'I have the right to work in the UK without sponsorship.';
  it.each<[string, Changes, string | null]>([
    [STATUS_UK, NEEDS_UK, NO_VISA],
    [STATUS_UK, {}, 'UK citizen.'],
    [STATUS_UK, uk(true, false), FREE_UK],
    // On a visa now, sponsorship later: which visa, nobody said.
    [STATUS_UK, uk(true, true), null],
    [STATUS_UK, uk(false, false), null],
    [STATUS_UK, RAVI, null],
    [
      'What is your visa status?',
      PEOPLE.DE,
      'No visa. I would need sponsorship to work in Germany.',
    ],
    ['Visa status', PEOPLE.LEE_IN_DE, 'I have the right to work in Germany without sponsorship.'],
    ['Right to work status', US_CITIZEN, 'US citizen.'],
    ['Work authorization', US_RESIDENT, 'I have the right to work in the US without sponsorship.'],
    ['What is your immigration status?', { countries: ['GB', 'DE'] }, null],
    ['What is your current visa status?', { countries: [] }, null],
    ['What is your current visa status?', PEOPLE.SILENT, null],
    // Something else than the status.
    ['Please confirm type of right to work document', NEEDS_UK, null],
    ['Visa type and expiry date', NEEDS_UK, null],
    ['When does your visa expire?', NEEDS_UK, null],
    ['What is your visa status in your current country of residence?', NEEDS_UK, null],
  ])('"%s" %j %s', (question, changes, answer) => {
    expect(text(question, changes)).toBe(answer);
    expect(ask(changes, fieldOf(question, 'long_text'))).toBe(answer);
  });

  it('a list or a yes and no is not written in words', () => {
    expect(pick(STATUS_UK, ['Citizen', 'Visa holder', 'Other'], NEEDS_UK)).not.toBe(NO_VISA);
    expect(yesNo(STATUS_UK, NEEDS_UK)).toBeNull();
  });

  it.each<[string, Changes, string | null]>([
    [
      DETAILS_UK,
      NEEDS_UK,
      "I would need sponsorship from the start; I don't hold a work visa for the UK.",
    ],
    // Needs none, or holds one now: when and which, nobody said.
    [DETAILS_UK, {}, null],
    [DETAILS_UK, uk(true, true), null],
    [DETAILS_UK, RAVI, null],
    ['If you require sponsorship, which visa do you hold now?', NEEDS_UK, null],
    ['If you are currently on a visa, please give its type and expiry date.', NEEDS_UK, null],
    ['If you have answered no above, please give details.', NEEDS_UK, null],
  ])('the follow-up "%s" %j %s', (question, changes, answer) => {
    expect(ask(changes, fieldOf(question, 'long_text'))).toBe(answer);
  });
});
