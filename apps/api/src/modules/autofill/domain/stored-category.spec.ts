import { describe, expect, it } from 'vitest';
import { storedCategory } from './stored-category.js';

describe('a category as stored', () => {
  it('reads as stored while its id is on the list', () => {
    expect(storedCategory({ category: 'why_leaving', subject: null, confident: true })).toEqual({
      category: 'why_leaving',
      subject: null,
      confident: true,
    });
  });
  it('an id taken off the list since reads as unknown, and is never confident', () => {
    expect(storedCategory({ category: 'a_removed_one', subject: 'x', confident: true })).toEqual({
      category: 'unknown',
      subject: null,
      confident: false,
    });
  });
  it('a question not categorised yet has no category', () => {
    expect(storedCategory({ category: null, subject: null, confident: null })).toBeNull();
  });
});
