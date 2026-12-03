import { describe, expect, it } from 'vitest';
import {
  HIDE_REASONS,
  HideJobRequest,
  MAX_HIDE_NOTE_LENGTH,
  SavedFilters,
  ShortlistOverrides,
} from './me.js';

const pathsOf =
  (schema: { safeParse(input: unknown): { success: boolean; error?: unknown } }) =>
  (input: unknown): string[] => {
    const parsed = schema.safeParse(input) as
      { success: true } | { success: false; error: { issues: { path: PropertyKey[] }[] } };
    return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
  };

describe('saved filters (PUT /me/filters), a JSON body', () => {
  const problems = pathsOf(SavedFilters);

  it('needs one role at least (data rule 8)', () => {
    expect(problems({})).toEqual(['roles']);
    expect(problems({ roles: [] })).toEqual(['roles']);
  });

  it('fills every other filter with its empty value, and no date leaves it to the api', () => {
    expect(SavedFilters.parse({ roles: ['backend'] })).toEqual({
      roles: ['backend'],
      levels: [],
      countries: [],
      remote: false,
      arrangements: [],
      skills: [],
      postedWithinDays: null,
    });
  });

  it('takes remote as a boolean, never the query string text', () => {
    expect(problems({ roles: ['backend'], remote: 'true' })).toEqual(['remote']);
    expect(SavedFilters.parse({ roles: ['backend'], remote: true }).remote).toBe(true);
  });

  it('upper-cases countries, keeps each list item once, and refuses a value outside a list', () => {
    const parsed = SavedFilters.parse({
      roles: ['backend', 'backend'],
      countries: ['de', 'DE', 'gb'],
      levels: ['entry'],
    });
    expect(parsed.roles).toEqual(['backend']);
    expect(parsed.countries).toEqual(['DE', 'GB']);
    expect(problems({ roles: ['backend'], levels: ['principal'] })).toEqual(['levels.0']);
    expect(problems({ roles: ['cook'] })).toEqual(['roles.0']);
    expect(problems({ roles: ['backend'], countries: ['Germany'] })).toEqual(['countries.0']);
    expect(problems({ roles: ['backend'], arrangements: ['office'] })).toEqual(['arrangements.0']);
  });

  it('a date window is a whole number of days from 1 to 365', () => {
    expect(SavedFilters.parse({ roles: ['backend'], postedWithinDays: 7 }).postedWithinDays).toBe(
      7,
    );
    expect(problems({ roles: ['backend'], postedWithinDays: 0 })).toEqual(['postedWithinDays']);
    expect(problems({ roles: ['backend'], postedWithinDays: 366 })).toEqual(['postedWithinDays']);
    expect(problems({ roles: ['backend'], postedWithinDays: 1.5 })).toEqual(['postedWithinDays']);
  });

  it('drops a field it does not know, such as a user id', () => {
    expect(SavedFilters.parse({ roles: ['backend'], userId: 'someone' })).not.toHaveProperty(
      'userId',
    );
  });

  it('refuses more than 50 skills, or a skill name longer than 60 characters', () => {
    const many = Array.from({ length: 51 }, (_, i) => `skill${i}`);
    expect(problems({ roles: ['backend'], skills: many })).toEqual(['skills']);
    expect(problems({ roles: ['backend'], skills: ['x'.repeat(61)] })).toEqual(['skills.0']);
  });
});

describe('GET /me/shortlist overrides, from the query string', () => {
  it('a filter not in the query is not there, so the saved one applies', () => {
    expect(ShortlistOverrides.parse({})).toEqual({});
    expect(ShortlistOverrides.parse({ levels: 'senior' })).toEqual({ levels: ['senior'] });
  });

  it('a filter in the query is read as GET /shortlist reads it', () => {
    expect(
      ShortlistOverrides.parse({ roles: 'backend,data', remote: 'true', countries: 'gb' }),
    ).toEqual({ roles: ['backend', 'data'], remote: true, countries: ['GB'] });
  });

  it('an empty roles is still refused (data rule 8)', () => {
    expect(pathsOf(ShortlistOverrides)({ roles: '' })).toEqual(['roles']);
  });
});

describe('"not for me" (POST /me/jobs/:id/hide)', () => {
  it('takes one reason from a short list and an optional note', () => {
    expect(HideJobRequest.parse({ reason: 'wrong_level' })).toEqual({
      reason: 'wrong_level',
      note: null,
    });
    expect(HideJobRequest.parse({ reason: 'other', note: '  On-call every week  ' })).toEqual({
      reason: 'other',
      note: 'On-call every week',
    });
    expect(HIDE_REASONS).toContain('other');
  });

  it('a blank note is no note; a reason outside the list or a long note is refused', () => {
    expect(HideJobRequest.parse({ reason: 'company', note: '   ' }).note).toBeNull();
    const problems = pathsOf(HideJobRequest);
    expect(problems({})).toEqual(['reason']);
    expect(problems({ reason: 'boring' })).toEqual(['reason']);
    expect(problems({ reason: 'other', note: 'x'.repeat(MAX_HIDE_NOTE_LENGTH + 1) })).toEqual([
      'note',
    ]);
  });
});
