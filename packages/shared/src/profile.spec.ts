import { describe, expect, it } from 'vitest';
import * as profile from './profile.js';
import { FIELDS, ProfilePatch, ProfileResponse } from './profile.js';

const problems = (input: unknown): string[] => {
  const parsed = ProfilePatch.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

describe('fields', () => {
  it('are the seven broad fields of work, software first (the only one supported today)', () => {
    expect([...FIELDS]).toEqual([
      'software',
      'sales_marketing',
      'finance',
      'healthcare',
      'arts_media',
      'law',
      'education_social',
    ]);
  });

  it('no longer map a field to shortlist roles', () => {
    expect('FIELD_ROLES' in profile).toBe(false);
  });

  it('refuses the old developer-only fields', () => {
    for (const old of ['ai_ml', 'data', 'infrastructure', 'security', 'management'])
      expect(problems({ field: old })).toEqual(['field']);
  });
});

describe('PATCH /me/profile', () => {
  it('keeps a first and last name beside the full name, for forms that ask them apart', () => {
    const contact = { fullName: 'Rami Fadi Example', firstName: ' Rami Fadi ', lastName: '' };
    expect(ProfilePatch.parse({ answers: { contact } }).answers?.contact).toEqual({
      fullName: 'Rami Fadi Example',
      firstName: 'Rami Fadi',
      lastName: null,
    });
    expect(problems({ answers: { contact: { firstName: 'x'.repeat(61) } } })).toEqual([
      'answers.contact.firstName',
    ]);
  });

  it('takes nothing at all, and drops a key it does not know', () => {
    expect(ProfilePatch.parse({})).toEqual({});
    expect(ProfilePatch.parse({ userId: 'x', field: 'finance' })).toEqual({ field: 'finance' });
  });

  it('refuses a field outside the list, and onboarded other than true', () => {
    expect(problems({ field: 'cooking' })).toEqual(['field']);
    expect(problems({ onboarded: false })).toEqual(['onboarded']);
  });

  it('reads an empty text as no answer, and trims', () => {
    const parsed = ProfilePatch.parse({
      answers: { home: { city: '  Lisbon ', region: '' }, notes: '' },
    });
    expect(parsed.answers?.home).toEqual({ city: 'Lisbon', region: null });
    expect(parsed.answers?.notes).toBeNull();
  });

  it('keeps a one-line street address, trimmed, at most 200 characters', () => {
    const parsed = ProfilePatch.parse({
      answers: { home: { street: ' 12 Example Street, Apt 4 ', city: 'Lisbon' } },
    });
    expect(parsed.answers?.home).toEqual({ street: '12 Example Street, Apt 4', city: 'Lisbon' });
    expect(ProfilePatch.parse({ answers: { home: { street: '' } } }).answers?.home).toEqual({
      street: null,
    });
    expect(problems({ answers: { home: { street: 'x'.repeat(201) } } })).toEqual([
      'answers.home.street',
    ]);
  });

  it('upper-cases country codes, keeps each citizenship once, and refuses a country named twice', () => {
    const parsed = ProfilePatch.parse({
      answers: {
        citizenships: ['pt', 'PT'],
        workCountries: [{ country: 'de', authorized: false, needsSponsorship: true }],
      },
    });
    expect(parsed.answers?.citizenships).toEqual(['PT']);
    expect(parsed.answers?.workCountries).toEqual([
      { country: 'DE', authorized: false, needsSponsorship: true },
    ]);
    expect(
      problems({ answers: { workCountries: [{ country: 'DE' }, { country: 'de' }] } }),
    ).toEqual(['answers.workCountries']);
    expect(problems({ answers: { citizenships: ['Portugal'] } })).toEqual([
      'answers.citizenships.0',
    ]);
  });

  it('adds https:// to a bare link and refuses anything that is not a web address', () => {
    const parsed = ProfilePatch.parse({
      answers: { contact: { github: 'github.com/sam', website: '' } },
    });
    expect(parsed.answers?.contact).toEqual({ github: 'https://github.com/sam', website: null });
    expect(problems({ answers: { contact: { linkedin: 'javascript:alert(1)' } } })).toEqual([
      'answers.contact.linkedin',
    ]);
  });

  it('takes a phone with a country code, and refuses letters', () => {
    expect(
      ProfilePatch.parse({ answers: { contact: { phone: '+351 900 000 000' } } }).answers?.contact
        ?.phone,
    ).toBe('+351 900 000 000');
    expect(problems({ answers: { contact: { phone: 'call me' } } })).toEqual([
      'answers.contact.phone',
    ]);
  });

  it('takes "prefer not to say" for every voluntary choice, and nothing outside the lists', () => {
    const parsed = ProfilePatch.parse({
      answers: { voluntary: { gender: 'prefer_not', disability: 'prefer_not' } },
    });
    expect(parsed.answers?.voluntary).toEqual({ gender: 'prefer_not', disability: 'prefer_not' });
    expect(problems({ answers: { voluntary: { ethnicity: 'martian' } } })).toEqual([
      'answers.voluntary.ethnicity',
    ]);
    expect(problems({ answers: { voluntary: { dateOfBirth: '31/01/1990' } } })).toEqual([
      'answers.voluntary.dateOfBirth',
    ]);
  });

  it('takes a year of pay in a currency of small units, up to ten billion', () => {
    const pay = { currency: 'VND', period: 'year', ask: 1_200_000_000 };
    expect(problems({ answers: { pay } })).toEqual([]);
    expect(problems({ answers: { pay: { ...pay, ask: 10_000_000_001 } } })).toEqual([
      'answers.pay.ask',
    ]);
  });

  it('takes pay as whole numbers with a currency code', () => {
    const parsed = ProfilePatch.parse({
      answers: { pay: { currency: 'eur', period: 'year', ask: 70000 } },
    });
    expect(parsed.answers?.pay).toEqual({ currency: 'EUR', period: 'year', ask: 70000 });
    expect(problems({ answers: { pay: { ask: 1.5 } } })).toEqual(['answers.pay.ask']);
    expect(problems({ answers: { pay: { currency: 'euro' } } })).toEqual(['answers.pay.currency']);
  });
});

describe('asking to be emailed when your field opens', () => {
  it('PATCH takes notifyWhenFieldOpens as true or false, and nothing else', () => {
    expect(ProfilePatch.parse({ notifyWhenFieldOpens: true })).toEqual({
      notifyWhenFieldOpens: true,
    });
    expect(ProfilePatch.parse({ notifyWhenFieldOpens: false })).toEqual({
      notifyWhenFieldOpens: false,
    });
    expect(problems({ notifyWhenFieldOpens: 'yes' })).toEqual(['notifyWhenFieldOpens']);
    expect(problems({ notifyWhenFieldOpens: null })).toEqual(['notifyWhenFieldOpens']);
  });

  it('the profile always says whether you asked', () => {
    const base = {
      field: 'finance',
      answers: {},
      resume: null,
      onboardedAt: null,
      updatedAt: null,
    };
    expect(ProfileResponse.safeParse(base).success).toBe(false);
    expect(
      ProfileResponse.parse({ ...base, notifyWhenFieldOpens: true }).notifyWhenFieldOpens,
    ).toBe(true);
  });
});

describe('GET /me/profile', () => {
  it('reads the empty profile of a user who has saved nothing', () => {
    const empty = {
      field: null,
      answers: {},
      resume: null,
      onboardedAt: null,
      updatedAt: null,
      notifyWhenFieldOpens: false,
    };
    expect(ProfileResponse.parse(empty)).toEqual(empty);
  });
});
