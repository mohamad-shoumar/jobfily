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
      remote: false,
      postedWithinDays: 7,
    });
  });

  it('counts remote jobs when remote is ticked or no arrangement is', () => {
    const form = { roles: ['qa_test' as const], levels: [], skills: '' };
    expect(filtersFrom({ ...form, arrangements: [] }, null).remote).toBe(true);
    expect(filtersFrom({ ...form, arrangements: ['remote', 'hybrid'] }, null).remote).toBe(true);
    expect(filtersFrom({ ...form, arrangements: ['hybrid'] }, null).remote).toBe(false);
  });
});

describe('the countries step', () => {
  it('puts your work countries in the filters, and leaves them when you list none', () => {
    const rows = [{ country: 'NL', authorized: false, needsSponsorship: true }];
    expect(withWorkCountries(saved, rows).countries).toEqual(['NL']);
    expect(withWorkCountries(saved, [])).toBe(saved);
  });
});

describe('pay boxes', () => {
  it('read a whole number with thousands separators, and nothing else', () => {
    expect(wholeNumber('70,000')).toBe(70000);
    expect(wholeNumber(' 85 000 ')).toBe(85000);
    expect(wholeNumber('')).toBeNull();
    expect(wholeNumber('lots')).toBeNull();
    expect(wholeNumber('-5')).toBeNull();
  });
});
