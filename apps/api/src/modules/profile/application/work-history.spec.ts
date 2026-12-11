import { WorkHistory } from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import type { StoredWorkHistory, WorkHistoryStore } from './ports/work-histories.js';
import { GetWorkHistory, MAX_WORK_TEXT, SaveWorkHistory } from './work-history.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');
const SAM = 'sam';
const ALEX = 'alex';

class MemoryWorkHistories implements WorkHistoryStore {
  rows = new Map<string, StoredWorkHistory>();
  async find(userId: string) {
    return this.rows.get(userId) ?? null;
  }
  async save(userId: string, history: StoredWorkHistory) {
    this.rows.set(userId, history);
    return history.updatedAt;
  }
}

const history = (input: unknown) => WorkHistory.parse(input);
const JOB = {
  company: 'Example Labs',
  title: 'Developer',
  location: null,
  start: '2022-03',
  end: null,
  current: true,
  description: null,
};
const SCHOOL = {
  school: 'University of Example',
  degree: 'BSc',
  field: null,
  start: null,
  end: '2020-06',
};

describe('work history', () => {
  let store: MemoryWorkHistories;
  beforeEach(() => {
    store = new MemoryWorkHistories();
  });

  it('nothing saved yet reads as two empty lists and no date', async () => {
    expect(await new GetWorkHistory(store).execute(SAM)).toEqual({
      work: [],
      education: [],
      updatedAt: null,
    });
  });

  it('a save replaces the whole history, in the order given, and leaves other users alone', async () => {
    const save = (at: Date) => new SaveWorkHistory(store, fixedClock(at));
    await save(T1).execute(SAM, history({ work: [JOB], education: [SCHOOL] }));
    const older = { ...JOB, company: 'Sample Systems', current: false, end: '2022-04' };
    const saved = await save(T2).execute(SAM, history({ work: [older, JOB], education: [] }));
    expect(saved).toEqual({ work: [older, JOB], education: [], updatedAt: T2 });
    expect(await new GetWorkHistory(store).execute(SAM)).toEqual(saved);
    expect((await new GetWorkHistory(store).execute(ALEX)).updatedAt).toBeNull();
  });

  it('a saved entry that no longer fits the contract is left out, and the others still read', async () => {
    store.rows.set(SAM, {
      work: [{ company: 'No title' }, JOB, 'not an entry', { ...JOB, start: '2024-01', end: 'x' }],
      education: [{ school: '' }, SCHOOL],
      updatedAt: T1,
    });
    expect(await new GetWorkHistory(store).execute(SAM)).toEqual({
      work: [JOB],
      education: [SCHOOL],
      updatedAt: T1,
    });
  });

  it('refuses text the database cannot keep, naming each field, and saves nothing', async () => {
    const result = await new SaveWorkHistory(store, fixedClock(T1)).execute(SAM, {
      work: [JOB, { ...JOB, description: 'a\u0000b' }],
      education: [{ ...SCHOOL, degree: '\ud800' }],
    });
    expect(result).toEqual({
      refused: [
        'work.1.description: a character that cannot be saved',
        'education.0.degree: a character that cannot be saved',
      ],
    });
    expect(store.rows.size).toBe(0);
  });

  it('refuses jobs whose text is too long once written as JSON, and saves nothing', async () => {
    // Each of these control characters takes six characters in JSON.
    const heavy = { ...JOB, description: '\u0001'.repeat(4000) };
    const work = Array.from({ length: 30 }, () => heavy);
    expect(JSON.stringify(work).length).toBeGreaterThan(MAX_WORK_TEXT);
    expect(
      await new SaveWorkHistory(store, fixedClock(T1)).execute(SAM, { work, education: [] }),
    ).toEqual({ refused: ['work: too much text'] });
    expect(store.rows.size).toBe(0);
  });
});
