import { describe, expect, it } from 'vitest';
import {
  QUESTION_CATEGORIES,
  REUSE_RULES,
  UNKNOWN_CATEGORY,
  categoryOf,
  sameSubject,
  subjectOf,
} from './question-categories.js';
import { questionKey } from './questions.js';

describe('the question categories', () => {
  it('each has a plain id, a description, three examples or more and a reuse rule', () => {
    for (const category of QUESTION_CATEGORIES) {
      expect(category.id).toMatch(/^[a-z][a-z0-9_]{0,59}$/);
      expect(category.description.length).toBeGreaterThan(20);
      expect(category.examples.length).toBeGreaterThanOrEqual(3);
      expect(REUSE_RULES).toContain(category.reuse);
    }
  });

  it('no two share an id, and none is called unknown', () => {
    const ids = QUESTION_CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(UNKNOWN_CATEGORY);
  });

  it('no example question is an example of two categories', () => {
    const keys = QUESTION_CATEGORIES.flatMap((c) => c.examples.map(questionKey));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('starts with about 40, of each reuse rule', () => {
    expect(QUESTION_CATEGORIES.length).toBeGreaterThanOrEqual(35);
    for (const rule of REUSE_RULES)
      expect(QUESTION_CATEGORIES.some((c) => c.reuse === rule)).toBe(true);
  });

  it('why leaving and a described project may be reused; why us and how you heard never', () => {
    expect(categoryOf('why_leaving')?.reuse).toBe('reuse');
    expect(categoryOf('project_story')?.reuse).toBe('reuse');
    expect(categoryOf('why_company')?.reuse).toBe('never');
    expect(categoryOf('how_heard')?.reuse).toBe('never');
    expect(categoryOf('cover_letter')?.reuse).toBe('never');
    expect(categoryOf('follow_up')?.reuse).toBe('never');
    expect(categoryOf('visa_sponsorship')?.reuse).toBe('profile');
  });

  it('years of experience name what they are years of, and are not trusted after six months', () => {
    const years = categoryOf('years_experience');
    expect(years?.subject).toBeTruthy();
    expect(years?.expiresAfterMonths).toBe(6);
    expect(categoryOf('language_level')?.subject).toBeTruthy();
    expect(categoryOf('why_leaving')?.subject).toBeUndefined();
  });

  it('only a category that asks one thing about the person is reused, so none of them expects a subject it cannot name', () => {
    for (const category of QUESTION_CATEGORIES.filter((c) => c.subject))
      expect(category.reuse).toBe('reuse');
  });

  it('only where any answer to one wording answers every other may a saved answer fill a form unseen', () => {
    for (const category of QUESTION_CATEGORIES.filter((c) => c.sameAnswer))
      expect(category.reuse).toBe('reuse');
    expect(categoryOf('why_leaving')?.sameAnswer).toBe(true);
    expect(categoryOf('years_experience')?.sameAnswer).toBe(true);
    // "One frontend project" and "an AI system you built" are one category and two answers.
    expect(categoryOf('project_story')?.sameAnswer).toBeFalsy();
    expect(categoryOf('ai_use')?.sameAnswer).toBeFalsy();
  });

  it('an id that is not on the list, or was taken off it, is no category', () => {
    expect(categoryOf('unknown')).toBeNull();
    expect(categoryOf('a_category_since_removed')).toBeNull();
    expect(categoryOf('')).toBeNull();
  });
});

describe('subjects', () => {
  it('are compared by their words alone', () => {
    expect(subjectOf('  Python ')).toBe('python');
    expect(subjectOf('C++')).toBe('c++');
    expect(subjectOf('')).toBeNull();
    expect(subjectOf('   ')).toBeNull();
    expect(subjectOf(null)).toBeNull();
  });
  it('the same subject in other spelling is the same; another subject is not', () => {
    expect(sameSubject('Python', 'python')).toBe(true);
    expect(sameSubject('English', 'German')).toBe(false);
    expect(sameSubject('C', 'C++')).toBe(false);
    expect(sameSubject(null, null)).toBe(true);
    expect(sameSubject('Python', null)).toBe(false);
  });
});
