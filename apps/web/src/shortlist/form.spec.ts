import { HIDE_REASONS } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_FORM,
  filtersSet,
  filtersSetLabel,
  fromSaved,
  HIDE_REASON_NAMES,
  toQuery,
  toSaved,
} from './form';

describe('the shortlist form', () => {
  it('starts with no role chosen, so the api asks for one (data rule 8)', () => {
    expect(toQuery(EMPTY_FORM)).toEqual({ roles: [] });
  });

  it('sends the chosen roles, levels and arrangements, and remote only when ticked', () => {
    const query = toQuery({
      ...EMPTY_FORM,
      roles: ['backend', 'data'],
      levels: ['entry'],
      arrangements: ['remote'],
      remote: true,
    });
    expect(query).toEqual({
      roles: ['backend', 'data'],
      levels: ['entry'],
      arrangements: ['remote'],
      remote: true,
    });
  });

  it('reads countries and skills typed with commas or spaces', () => {
    const query = toQuery({ ...EMPTY_FORM, countries: 'de, gb  nl', skills: 'Go, react native' });
    expect(query.countries).toEqual(['DE', 'GB', 'NL']);
    expect(query.skills).toEqual(['Go', 'react native']);
  });

  it('sends a date window only when one is picked: the api fills in 30 days', () => {
    expect(toQuery({ ...EMPTY_FORM, postedWithinDays: '' })).not.toHaveProperty('postedWithinDays');
    expect(toQuery({ ...EMPTY_FORM, postedWithinDays: '7' }).postedWithinDays).toBe(7);
  });
});

describe('the form and the saved filters (onboarding, the signed-in shortlist)', () => {
  it('fills the form from saved filters, lists joined for typing', () => {
    expect(
      fromSaved({
        roles: ['backend'],
        levels: ['mid'],
        countries: ['DE', 'GB'],
        remote: true,
        arrangements: ['remote'],
        skills: ['go', 'postgresql'],
        postedWithinDays: 90,
      }),
    ).toEqual({
      roles: ['backend'],
      levels: ['mid'],
      countries: 'DE, GB',
      remote: true,
      arrangements: ['remote'],
      skills: 'go, postgresql',
      postedWithinDays: '90',
    });
  });

  it('no saved date is the default window in the form', () => {
    const saved = {
      roles: ['data' as const],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
      postedWithinDays: null,
    };
    expect(fromSaved(saved).postedWithinDays).toBe('');
    expect(toSaved(fromSaved(saved))).toEqual(saved);
  });

  it('saves every filter as typed, so emptying one saves it empty', () => {
    expect(
      toSaved({
        ...EMPTY_FORM,
        roles: ['frontend'],
        countries: 'nl de',
        skills: 'React, TypeScript',
        postedWithinDays: '7',
      }),
    ).toEqual({
      roles: ['frontend'],
      levels: [],
      countries: ['NL', 'DE'],
      remote: false,
      arrangements: [],
      skills: ['React', 'TypeScript'],
      postedWithinDays: 7,
    });
  });

  it('names every "not for me" reason the api takes', () => {
    expect(Object.keys(HIDE_REASON_NAMES)).toEqual([...HIDE_REASONS]);
  });
});

describe('how many filters are set, for the folded filters button', () => {
  it('none on an empty form', () => {
    expect(filtersSet(EMPTY_FORM)).toBe(0);
    expect(filtersSetLabel(EMPTY_FORM)).toBe('none set');
  });

  it('counts each filter once, however many of its choices are ticked', () => {
    expect(filtersSet({ ...EMPTY_FORM, roles: ['backend', 'data', 'mobile'] })).toBe(1);
    expect(filtersSetLabel({ ...EMPTY_FORM, roles: ['backend', 'data'] })).toBe('1 set');
  });

  it('counts every filter the form has: roles, levels, arrangement, countries, remote, skills and the date', () => {
    const full = {
      roles: ['backend' as const],
      levels: ['entry' as const],
      arrangements: ['hybrid' as const],
      countries: 'DE, GB',
      remote: true,
      skills: 'Go',
      postedWithinDays: '7',
    };
    expect(filtersSet(full)).toBe(7);
    expect(filtersSetLabel(full)).toBe('7 set');
  });

  it('text that is only spaces or commas is not a filter', () => {
    expect(filtersSet({ ...EMPTY_FORM, countries: ' , ', skills: '  ' })).toBe(0);
  });
});
