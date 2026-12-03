import { describe, expect, it } from 'vitest';
import { sinceOf } from './filters.js';

describe('posted within N days', () => {
  it('starts N whole days before now', () => {
    const now = new Date('2026-12-03T15:30:00.250Z');
    expect(sinceOf(now, 30)).toEqual(new Date('2026-11-03T15:30:00.250Z'));
    expect(sinceOf(now, 1)).toEqual(new Date('2026-12-02T15:30:00.250Z'));
  });
});
