import { describe, expect, it } from 'vitest';
import { filtersFor, NO_SAVED_FILTERS, type SavedShortlistFilters } from './my-filters.js';

const SAVED: SavedShortlistFilters = {
  roles: ['backend'],
  levels: ['mid'],
  countries: ['DE'],
  remote: true,
  arrangements: ['remote', 'hybrid'],
  skills: ['go', 'postgresql'],
  postedWithinDays: 7,
};

describe("a signed-in user's shortlist filters: saved, then the request's overrides", () => {
  it('with no overrides, the saved filters apply as saved', () => {
    expect(filtersFor(SAVED, {})).toEqual({
      filters: {
        roles: ['backend'],
        levels: ['mid'],
        countries: ['DE'],
        remote: true,
        arrangements: ['remote', 'hybrid'],
        skills: ['go', 'postgresql'],
        postedWithinDays: 7,
      },
      retiredSkills: [],
    });
  });

  it('filters saved with "UK", before it was read as GB, find the jobs tagged GB', () => {
    expect(filtersFor({ ...SAVED, countries: ['UK', 'DE', 'GB'] }, {}).filters.countries).toEqual([
      'GB',
      'DE',
    ]);
  });

  it('each filter the request names replaces the saved one, and only that one', () => {
    const { filters } = filtersFor(SAVED, { levels: ['senior'], remote: false, countries: [] });
    expect(filters).toEqual({
      roles: ['backend'],
      levels: ['senior'],
      countries: [],
      remote: false,
      arrangements: ['remote', 'hybrid'],
      skills: ['go', 'postgresql'],
      postedWithinDays: 7,
    });
    expect(filtersFor(SAVED, { roles: ['data'] }).filters.roles).toEqual(['data']);
    expect(filtersFor(SAVED, { arrangements: ['onsite'] }).filters.arrangements).toEqual([
      'onsite',
    ]);
    expect(filtersFor(SAVED, { postedWithinDays: 365 }).filters.postedWithinDays).toBe(365);
  });

  it('no saved date leaves the date out, so data rule 8 fills in 30 days', () => {
    const { filters } = filtersFor({ ...SAVED, postedWithinDays: null }, {});
    expect(filters).not.toHaveProperty('postedWithinDays');
  });

  it('with nothing saved, only the overrides apply; no role stays no role (data rule 8 refuses it)', () => {
    expect(filtersFor(null, {}).retiredSkills).toEqual([]);
    expect(filtersFor(null, {}).filters).toEqual({
      roles: [],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
    });
    expect(filtersFor(null, { roles: ['mobile'] }).filters.roles).toEqual(['mobile']);
    expect(NO_SAVED_FILTERS.roles).toEqual([]);
  });

  it('a saved skill the registry has since retired or never knew is left out and named, not refused', () => {
    const { filters, retiredSkills } = filtersFor(
      { ...SAVED, skills: ['go', 'cobol-on-cogs', 'Postgres'] },
      {},
    );
    expect(filters.skills).toEqual(['go', 'postgresql']);
    expect(retiredSkills).toEqual(['cobol-on-cogs']);
  });

  it('skills the request names replace the saved ones as given, for the shortlist to check', () => {
    const { filters, retiredSkills } = filtersFor(
      { ...SAVED, skills: ['cobol-on-cogs'] },
      { skills: ['rust', 'not-a-skill'] },
    );
    expect(filters.skills).toEqual(['rust', 'not-a-skill']);
    expect(retiredSkills).toEqual([]);
  });
});
