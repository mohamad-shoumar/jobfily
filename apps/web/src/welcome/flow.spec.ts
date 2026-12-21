import { describe, expect, it } from 'vitest';
import {
  FIELD_NAMES,
  filtersForCountries,
  isSupported,
  nextStep,
  notifyLine,
  previousStep,
  soonText,
  soonView,
  startingFilters,
  STEPS,
  stepFrom,
  wholeNumber,
  withWorkCountries,
} from './flow';

const saved = {
  roles: ['backend' as const],
  levels: ['mid' as const],
  arrangements: [],
  skills: ['Go'],
  countries: ['DE'],
  remote: true,
  postedWithinDays: 7,
};

describe('welcome steps', () => {
  it('starts with the field, before the CV, and ends with the assistant', () => {
    expect(STEPS[0]).toBe('field');
    expect(STEPS[1]).toBe('cv');
    expect(STEPS.at(-1)).toBe('assistant');
  });

  it('reads the step from the address, the field when it names none it knows', () => {
    expect(stepFrom('?step=countries')).toBe('countries');
    expect(stepFrom('?step=nope')).toBe('field');
    expect(stepFrom('')).toBe('field');
  });

  it('moves forward and back, with nothing past either end', () => {
    expect(nextStep('field')).toBe('cv');
    expect(nextStep('cv')).toBe('home');
    expect(nextStep('assistant')).toBeNull();
    expect(previousStep('cv')).toBe('field');
    expect(previousStep('field')).toBeNull();
  });
});

describe('the field step', () => {
  it('offers seven broad fields, and only software has jobs yet', () => {
    const fields = Object.keys(FIELD_NAMES) as (keyof typeof FIELD_NAMES)[];
    expect(fields).toHaveLength(7);
    expect(fields.filter(isSupported)).toEqual(['software']);
  });

  it('starts a shortlist with the developer roles and nothing else narrowed', () => {
    const filters = startingFilters();
    expect(filters.roles).toContain('backend');
    expect(filters).toMatchObject({ levels: [], arrangements: [], countries: [], remote: false });
  });
});

describe('the countries step', () => {
  it('puts your work countries in the filters, with remote jobs too unless you want none', () => {
    const rows = [{ country: 'NL', authorized: false, needsSponsorship: true }];
    const none = { ...saved, countries: [], remote: false };
    expect(withWorkCountries(none, rows)).toMatchObject({ countries: ['NL'], remote: true });
    const onsite = { ...none, arrangements: ['onsite' as const] };
    expect(withWorkCountries(onsite, rows)).toMatchObject({ countries: ['NL'], remote: false });
    expect(withWorkCountries(saved, []).countries).toEqual(['DE']);
  });

  it('keeps the filters with your work countries as you change them, until you pick other countries there', () => {
    const rows = (...codes: string[]) => codes.map((country) => ({ country }));
    const fromSteps = { ...saved, countries: ['PT', 'ES'], remote: true };
    // A country added or swapped on a second visit reaches the shortlist too, in any order.
    expect(filtersForCountries(fromSteps, rows('ES', 'PT'), rows('ES', 'PT', 'GB'))).toMatchObject({
      countries: ['ES', 'PT', 'GB'],
      remote: true,
    });
    // Remote jobs turned off in the filters stay off.
    expect(
      filtersForCountries({ ...fromSteps, remote: false }, rows('PT', 'ES'), rows('PT'))?.remote,
    ).toBe(false);
    // The last one taken away: no country is asked for any more.
    expect(filtersForCountries(fromSteps, rows('PT', 'ES'), [])).toMatchObject({
      countries: [],
      remote: false,
    });
    // Nothing chosen yet: the first countries go in.
    const none = { ...saved, countries: [], remote: false };
    expect(filtersForCountries(none, [], rows('NL'))?.countries).toEqual(['NL']);
    // Countries set in the filters themselves stay as they are.
    expect(filtersForCountries(saved, rows('PT'), rows('PT', 'GB'))).toBeNull();
    // Nothing to change.
    expect(filtersForCountries(none, [], [])).toBeNull();
    expect(filtersForCountries(fromSteps, rows('PT', 'ES'), rows('PT', 'ES'))).toBeNull();
  });

  it('sends only the filters, never the saved date of the response', () => {
    const response = { ...saved, updatedAt: '2026-12-01T00:00:00Z' };
    expect(Object.keys(withWorkCountries(response, []))).not.toContain('updatedAt');
  });
});

describe('pay boxes', () => {
  it('read a whole number with thousands separators; blank is no answer', () => {
    expect(wholeNumber('70,000')).toBe(70000);
    expect(wholeNumber(' 85 000 ')).toBe(85000);
    expect(wholeNumber('  ')).toBeNull();
    // A year's pay in Vietnamese dong.
    expect(wholeNumber('1,200,000,000')).toBe(1_200_000_000);
  });

  it('refuse a decimal or words, rather than reading 45.50 as 4550', () => {
    expect(wholeNumber('45.50')).toBeUndefined();
    expect(wholeNumber('70.000')).toBeUndefined();
    expect(wholeNumber('lots')).toBeUndefined();
    expect(wholeNumber('-5')).toBeUndefined();
  });
});

describe('a field with no jobs yet: the coming-soon dialog', () => {
  const profile = (
    field: 'finance' | 'law' | 'software' | null,
    notifyWhenFieldOpens: boolean,
  ) => ({
    field,
    notifyWhenFieldOpens,
  });

  it('offers the email until you asked for this field', () => {
    expect(soonView(profile('finance', false), 'finance', false)).toBe('offer');
    // A request for another field is not one for this field.
    expect(soonView(profile('law', true), 'finance', false)).toBe('offer');
  });

  it('says it is done right after you ask, and that you already asked when you come back', () => {
    expect(soonView(profile('finance', true), 'finance', true)).toBe('done');
    expect(soonView(profile('finance', true), 'finance', false)).toBe('asked');
  });

  it('names the field and the address the email would go to', () => {
    const offer = soonText('finance', 'ada@jobfily.example', 'offer');
    expect(offer.heading).toBe('Finance is coming soon');
    expect(offer.text).toBe(
      'Joblify only has software jobs for now. Want an email when Finance jobs open?',
    );
    expect(soonText('arts_media', 'ada@jobfily.example', 'done').text).toBe(
      "Done. We'll email ada@jobfily.example when Arts & media jobs open.",
    );
    expect(soonText('law', 'ada@jobfily.example', 'asked').text).toBe(
      "You already asked. We'll email ada@jobfily.example when Law jobs open.",
    );
  });
});

describe('the account page line about your field', () => {
  it('shows only when you asked, naming the field', () => {
    expect(notifyLine({ field: 'healthcare', notifyWhenFieldOpens: true })).toBe(
      "We'll email you when Healthcare jobs open.",
    );
    expect(notifyLine({ field: 'healthcare', notifyWhenFieldOpens: false })).toBeNull();
    expect(notifyLine({ field: null, notifyWhenFieldOpens: true })).toBeNull();
  });
});
