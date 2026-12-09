import { describe, expect, it } from 'vitest';
import {
  FIELD_NAMES,
  isSupported,
  nextStep,
  previousStep,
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
  });

  it('refuse a decimal or words, rather than reading 45.50 as 4550', () => {
    expect(wholeNumber('45.50')).toBeUndefined();
    expect(wholeNumber('70.000')).toBeUndefined();
    expect(wholeNumber('lots')).toBeUndefined();
    expect(wholeNumber('-5')).toBeUndefined();
  });
});
