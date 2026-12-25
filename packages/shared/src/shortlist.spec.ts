import { describe, expect, it } from 'vitest';
import { DEFAULT_POSTED_WITHIN_DAYS, ShortlistQuery, shortlistSearch } from './shortlist.js';

const issuesOf = (input: unknown): string[] => {
  const parsed = ShortlistQuery.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

describe('shortlist filters (data rule 8)', () => {
  it('a request with no role is refused, naming roles', () => {
    expect(issuesOf({})).toEqual(['roles']);
    expect(issuesOf({ roles: '' })).toEqual(['roles']);
    expect(issuesOf({ roles: [] })).toEqual(['roles']);
  });

  it('a request with no date gets the last 30 days', () => {
    const parsed = ShortlistQuery.parse({ roles: 'backend' });
    expect(DEFAULT_POSTED_WITHIN_DAYS).toBe(30);
    expect(parsed.postedWithinDays).toBe(30);
  });

  it('every other filter is optional and empty by default', () => {
    expect(ShortlistQuery.parse({ roles: 'backend' })).toEqual({
      roles: ['backend'],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
      postedWithinDays: 30,
      limit: 20,
    });
  });

  it('reads a list written with commas or with the parameter repeated', () => {
    const parsed = ShortlistQuery.parse({
      roles: ['backend,frontend', 'full_stack'],
      levels: 'entry, mid',
      countries: 'de,GB',
      skills: 'Go,react native',
    });
    expect(parsed.roles).toEqual(['backend', 'frontend', 'full_stack']);
    expect(parsed.levels).toEqual(['entry', 'mid']);
    expect(parsed.countries).toEqual(['DE', 'GB']);
    expect(parsed.skills).toEqual(['Go', 'react native']);
  });

  it('a repeated value is kept once', () => {
    expect(ShortlistQuery.parse({ roles: 'backend,backend' }).roles).toEqual(['backend']);
  });

  it('refuses a role, level or arrangement outside the catalog vocabulary', () => {
    expect(issuesOf({ roles: 'backend,chef' })).toEqual(['roles.1']);
    expect(issuesOf({ roles: 'backend', levels: 'principal' })).toEqual(['levels.0']);
    expect(issuesOf({ roles: 'backend', arrangements: 'office' })).toEqual(['arrangements.0']);
  });

  it('a list longer than its limit is one problem, so a long address never gets a huge answer', () => {
    const wrong = Array.from({ length: 2_000 }, (_, i) => `x${i}`).join(',');
    for (const field of ['roles', 'levels', 'countries', 'arrangements', 'skills'])
      expect(issuesOf({ roles: 'backend', [field]: wrong }), field).toEqual([field]);
  });

  it('a country is a two-letter code', () => {
    expect(issuesOf({ roles: 'backend', countries: 'Germany' })).toEqual(['countries.0']);
    expect(issuesOf({ roles: 'backend', countries: '*' })).toEqual(['countries.0']);
  });

  it('"UK" reads as GB, the code jobs carry, so a search for it finds the jobs there', () => {
    expect(ShortlistQuery.parse({ roles: 'backend', countries: 'uk,GB,DE' }).countries).toEqual([
      'GB',
      'DE',
    ]);
  });

  it('remote is true or false, nothing else', () => {
    expect(ShortlistQuery.parse({ roles: 'backend', remote: 'true' }).remote).toBe(true);
    expect(ShortlistQuery.parse({ roles: 'backend', remote: 'false' }).remote).toBe(false);
    expect(issuesOf({ roles: 'backend', remote: 'yes' })).toEqual(['remote']);
  });

  it('posted within N days is a whole number from 1 to 365', () => {
    expect(ShortlistQuery.parse({ roles: 'backend', postedWithinDays: '7' }).postedWithinDays).toBe(
      7,
    );
    for (const days of ['0', '366', '1.5', 'week']) {
      expect(issuesOf({ roles: 'backend', postedWithinDays: days })).toEqual(['postedWithinDays']);
    }
  });

  it('a page holds 1 to 50 jobs', () => {
    expect(ShortlistQuery.parse({ roles: 'backend', limit: '50' }).limit).toBe(50);
    expect(issuesOf({ roles: 'backend', limit: '51' })).toEqual(['limit']);
    expect(issuesOf({ roles: 'backend', limit: '0' })).toEqual(['limit']);
  });

  it('the query string the web app sends reads back as the same filters', () => {
    const filters = ShortlistQuery.parse({
      roles: 'backend,data',
      levels: 'mid',
      countries: 'DE',
      remote: 'true',
      arrangements: 'remote,hybrid',
      skills: 'go,postgresql',
      postedWithinDays: '14',
      limit: '10',
    });
    const search = shortlistSearch({ ...filters, cursor: 'abc' });
    const params = search.split('&').map((pair) => pair.split('=').map(decodeURIComponent));
    const back = ShortlistQuery.parse(Object.fromEntries(params));
    expect(back).toEqual({ ...filters, cursor: 'abc' });
  });

  it('leaves empty filters out of the query string', () => {
    expect(shortlistSearch({ roles: ['backend'] })).toBe('roles=backend');
  });
});
