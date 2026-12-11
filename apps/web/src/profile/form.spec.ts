import { WorkHistory } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import {
  emptyJob,
  emptySchool,
  type HistoryDraft,
  monthName,
  moved,
  period,
  problemsOf,
  sameHistory,
  toDraft,
  toHistory,
  years,
} from './form';

const SAVED = WorkHistory.parse({
  work: [
    {
      company: 'Example Labs',
      title: 'Developer',
      location: 'Porto',
      start: '2022-03',
      current: true,
      description: 'Built the booking service.',
    },
    { company: 'Sample Systems', title: 'Intern', start: '2019-09', end: '2022-02' },
  ],
  education: [{ school: 'University of Example', degree: 'BSc', end: '2019-06' }],
});

const withJob = (change: object): HistoryDraft => ({
  work: [{ ...emptyJob(), company: 'Example Labs', title: 'Developer', ...change }],
  education: [],
});

describe('the work history form', () => {
  it('a saved history comes back out of the form as it went in', () => {
    const draft = toDraft(SAVED);
    expect(problemsOf(draft)).toEqual({});
    expect(WorkHistory.parse(toHistory(draft))).toEqual(SAVED);
  });

  it('boxes left empty are saved as not given', () => {
    expect(WorkHistory.parse(toHistory(withJob({}))).work[0]).toEqual({
      company: 'Example Labs',
      title: 'Developer',
      location: null,
      start: null,
      end: null,
      current: false,
      description: null,
    });
  });

  it('"I work here now" drops an end already picked', () => {
    const job = withJob({
      start: { month: '03', year: '2022' },
      end: { month: '04', year: '2023' },
      current: true,
    });
    expect(toHistory(job).work[0]).toMatchObject({ start: '2022-03', end: null, current: true });
    expect(problemsOf(job)).toEqual({});
  });

  it('says what is missing or wrong, under the entry and its field', () => {
    const job = { ...emptyJob(), title: 'Developer' };
    const school = emptySchool();
    expect(problemsOf({ work: [job], education: [school] })).toEqual({
      [job.id]: { company: 'Enter the company.' },
      [school.id]: { school: 'Enter the school.' },
    });
  });

  it('a month without its year, or a year without its month, is asked for, not dropped', () => {
    const draft = withJob({ start: { month: '03', year: '' }, end: { month: '', year: '2023' } });
    expect(Object.values(problemsOf(draft))).toEqual([
      { start: 'Pick the year too.', end: 'Pick the month too.' },
    ]);
  });

  it('an end before the start is a problem of the end', () => {
    const draft = withJob({
      start: { month: '03', year: '2022' },
      end: { month: '02', year: '2022' },
    });
    expect(Object.values(problemsOf(draft))).toEqual([{ end: 'This is before the start.' }]);
  });

  it('a text over its limit says how long it may be', () => {
    const draft = withJob({ description: 'x'.repeat(4001) });
    expect(Object.values(problemsOf(draft))).toEqual([
      { description: 'At most 4,000 characters. This has 4,001.' },
    ]);
  });

  it('knows whether anything changed, whatever was opened or put back', () => {
    const draft = toDraft(SAVED);
    expect(sameHistory(draft, toDraft(SAVED))).toBe(true);
    const renamed = { ...draft, work: [{ ...draft.work[0]!, title: 'Lead' }, draft.work[1]!] };
    expect(sameHistory(renamed, draft)).toBe(false);
    expect(sameHistory({ ...draft, work: moved(draft.work, 0, 1) }, draft)).toBe(false);
    expect(sameHistory({ ...draft, work: moved(moved(draft.work, 0, 1), 1, -1) }, draft)).toBe(
      true,
    );
  });
});

describe('moving an entry', () => {
  it('swaps it with its neighbour, and stays put at either end', () => {
    expect(moved(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});

describe('dates', () => {
  it('reads as a period, with "now" for a current job and nothing made up for a missing date', () => {
    const at = (year: string, month = '03') => ({ month, year });
    const none = { month: '', year: '' };
    expect(period({ start: at('2022'), end: none, current: true })).toBe('Mar 2022 – now');
    expect(period({ start: at('2019', '09'), end: at('2022', '02') })).toBe('Sep 2019 – Feb 2022');
    expect(period({ start: none, end: at('2022') })).toBe('until Mar 2022');
    expect(period({ start: at('2022'), end: none })).toBe('from Mar 2022');
    expect(period({ start: none, end: none })).toBe('');
    expect(monthName('12')).toBe('December');
  });

  it('offers the years to come for a degree not finished yet, and always the saved year', () => {
    const list = years(2026, '');
    expect(list[0]).toBe('2032');
    expect(list.at(-1)).toBe('1950');
    expect(years(2026, '1941').at(-1)).toBe('1941');
    expect(years(2026, '2045')[0]).toBe('2045');
  });
});
