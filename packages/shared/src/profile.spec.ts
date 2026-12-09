import { describe, expect, it } from 'vitest';
import { FIELD_ROLES, FIELDS, ProfilePatch, ProfileResponse } from './profile.js';
import { SHORTLIST_ROLES } from './shortlist.js';

const problems = (input: unknown): string[] => {
  const parsed = ProfilePatch.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

describe('fields', () => {
  it('give every field one role at least, and every role belongs to exactly one field', () => {
    for (const field of FIELDS) expect(FIELD_ROLES[field].length).toBeGreaterThan(0);
    const all = FIELDS.flatMap((f) => FIELD_ROLES[f]);
    expect([...all].sort()).toEqual([...SHORTLIST_ROLES].sort());
  });
});

describe('PATCH /me/profile', () => {
  it('takes nothing at all, and drops a key it does not know', () => {
    expect(ProfilePatch.parse({})).toEqual({});
    expect(ProfilePatch.parse({ userId: 'x', field: 'data' })).toEqual({ field: 'data' });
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

  it('takes pay as whole numbers with a currency code', () => {
    const parsed = ProfilePatch.parse({
      answers: { pay: { currency: 'eur', period: 'year', ask: 70000 } },
    });
    expect(parsed.answers?.pay).toEqual({ currency: 'EUR', period: 'year', ask: 70000 });
    expect(problems({ answers: { pay: { ask: 1.5 } } })).toEqual(['answers.pay.ask']);
    expect(problems({ answers: { pay: { currency: 'euro' } } })).toEqual(['answers.pay.currency']);
  });
});

describe('GET /me/profile', () => {
  it('reads the empty profile of a user who has saved nothing', () => {
    expect(
      ProfileResponse.parse({
        field: null,
        answers: {},
        resume: null,
        onboardedAt: null,
        updatedAt: null,
      }),
    ).toEqual({ field: null, answers: {}, resume: null, onboardedAt: null, updatedAt: null });
  });
});
