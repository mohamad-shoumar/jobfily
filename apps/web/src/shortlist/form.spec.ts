import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, toQuery } from './form';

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
