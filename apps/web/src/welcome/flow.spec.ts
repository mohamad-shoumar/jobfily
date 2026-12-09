import { describe, expect, it } from 'vitest';
import {
  filtersFrom,
  nextStep,
  previousStep,
  rolesFormFrom,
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
    expect(nextStep('assistant')).toBeNull();
    expect(previousStep('cv')).toBe('field');
    expect(previousStep('field')).toBeNull();
  });
});

describe('the roles step', () => {
  it('ticks the roles of your field when nothing is saved, and nothing else', () => {
    expect(rolesFormFrom(null, 'ai_ml')).toEqual({
      roles: ['ai_engineer', 'ml_researcher'],
      levels: [],
      arrangements: [],
      skills: '',
    });
    expect(rolesFormFrom(null, null).roles).toEqual([]);
  });

  it('starts from your saved filters when you have some, whatever the field', () => {
    expect(rolesFormFrom(saved, 'data')).toEqual({
      roles: ['backend'],
      levels: ['mid'],
      arrangements: [],
      skills: 'Go',
    });
  });

  it('keeps the saved countries and date window, and reads the skills once each', () => {
    const out = filtersFrom(
      { roles: ['frontend'], levels: [], arrangements: ['onsite'], skills: ' React, , React,Go ' },
      saved,
    );
    expect(out).toEqual({
      roles: ['frontend'],
      levels: [],
      arrangements: ['onsite'],
      skills: ['React', 'Go'],
      countries: ['DE'],
      remote: true,
      postedWithinDays: 7,
    });
  });

  it('never asks for remote jobs alone: with no countries, remote stays off', () => {
    const form = { roles: ['qa_test' as const], levels: [], skills: '' };
    expect(filtersFrom({ ...form, arrangements: [] }, null).remote).toBe(false);
    expect(filtersFrom({ ...form, arrangements: ['remote'] }, null).remote).toBe(false);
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
