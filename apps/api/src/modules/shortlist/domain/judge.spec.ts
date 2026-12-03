import { describe, expect, it } from 'vitest';
import type { ShortlistFilters } from './filters.js';
import { explain, fits, type ShortlistJobFacts } from './judge.js';

// The words quoted below are from real tune postings (evals/tagger/tune.json): lever:masterborn-2
// "Junior Backend Developer (Node.js)", ashby:surfshark "Senior Backend Engineer (Go) (Incogni)",
// greenhouse:sphinxdefense "Backend Engineer" and greenhouse:canonical "Ubuntu Security Engineer".
const LISTED = new Date('2026-11-20T10:00:00Z');
const SINCE = new Date('2026-11-03T00:00:00Z');

function job(overrides: Partial<ShortlistJobFacts> = {}): ShortlistJobFacts {
  return {
    role: 'backend',
    level: null,
    yearsMin: null,
    arrangement: null,
    countries: [],
    skills: [],
    evidence: { role: 'Backend Engineer', skills: {} },
    listedAt: LISTED,
    ...overrides,
  };
}

function filters(overrides: Partial<ShortlistFilters> = {}): ShortlistFilters {
  return {
    roles: ['backend'],
    levels: [],
    countries: [],
    remote: false,
    arrangements: [],
    skills: [],
    postedWithinDays: 30,
    ...overrides,
  };
}

const SENIOR = job({
  level: 'senior',
  evidence: { role: 'Backend Engineer', level: 'Senior', skills: {} },
});
const FIVE_YEARS = job({
  yearsMin: 5,
  evidence: { role: 'Backend Engineer', yearsMin: '5+ years of experience', skills: {} },
});

describe('fits: role and level decide what is in (ADR 005)', () => {
  it('a job of another role is out', () => {
    expect(fits(job({ role: 'frontend' }), filters(), SINCE)).toBe(false);
    expect(
      fits(job({ role: 'frontend' }), filters({ roles: ['backend', 'frontend'] }), SINCE),
    ).toBe(true);
  });

  it('a job with no level and no years shows for a junior filter: missing is not against', () => {
    expect(fits(job(), filters({ levels: ['entry'] }), SINCE)).toBe(true);
  });

  it('a job tagged senior never shows for a junior filter', () => {
    expect(fits(SENIOR, filters({ levels: ['entry'] }), SINCE)).toBe(false);
    expect(fits(SENIOR, filters({ levels: ['entry', 'senior'] }), SINCE)).toBe(true);
  });

  it('with no level stated, required years decide by the same brackets (0-1, 2-4, 5-7, 8+)', () => {
    expect(fits(FIVE_YEARS, filters({ levels: ['entry', 'mid'] }), SINCE)).toBe(false);
    expect(fits(FIVE_YEARS, filters({ levels: ['senior'] }), SINCE)).toBe(true);
    const brackets: [number, string][] = [
      [0, 'entry'],
      [1, 'entry'],
      [2, 'mid'],
      [4, 'mid'],
      [5, 'senior'],
      [7, 'senior'],
      [8, 'staff_plus'],
    ];
    for (const [years, level] of brackets) {
      const j = job({ yearsMin: years });
      expect(fits(j, filters({ levels: [level as 'entry'] }), SINCE), `${years} years`).toBe(true);
    }
  });

  it('a stated level wins over years', () => {
    const j = job({ level: 'mid', yearsMin: 6 });
    expect(fits(j, filters({ levels: ['mid'] }), SINCE)).toBe(true);
    expect(fits(j, filters({ levels: ['senior'] }), SINCE)).toBe(false);
  });

  it('no level filter takes every level', () => {
    expect(fits(SENIOR, filters(), SINCE)).toBe(true);
  });
});

describe('fits: place (countries and remote)', () => {
  const US_ONSITE = job({ countries: ['US'], arrangement: 'onsite' });
  const US_REMOTE = job({ countries: ['US'], arrangement: 'remote' });
  const ANYWHERE = job({ countries: ['*'], arrangement: 'remote' });
  const NO_PLACE = job();
  const NO_PLACE_ONSITE = job({ arrangement: 'onsite' });

  const cases: [string, ShortlistJobFacts, Partial<ShortlistFilters>, boolean][] = [
    ['no place filter: a US job', US_ONSITE, {}, true],
    ['countries DE: a US job is out', US_ONSITE, { countries: ['DE'] }, false],
    ['countries DE, US: a US job is in', US_ONSITE, { countries: ['DE', 'US'] }, true],
    ['countries DE: a job open to anywhere is in', ANYWHERE, { countries: ['DE'] }, true],
    ['countries DE: a job with no place is in', NO_PLACE, { countries: ['DE'] }, true],
    ['countries DE: a US-only remote job is out', US_REMOTE, { countries: ['DE'] }, false],
    [
      'countries DE and remote: a US-only remote job is still out',
      US_REMOTE,
      { countries: ['DE'], remote: true },
      false,
    ],
    ['remote, no countries: a US remote job is in', US_REMOTE, { remote: true }, true],
    ['remote, no countries: a US on-site job is out', US_ONSITE, { remote: true }, false],
    ['remote, no countries: a job with no arrangement is in', NO_PLACE, { remote: true }, true],
    [
      'remote, no countries: an on-site job with no place is out',
      NO_PLACE_ONSITE,
      { remote: true },
      false,
    ],
    ['remote, no countries: a job open to anywhere is in', ANYWHERE, { remote: true }, true],
  ];
  for (const [name, j, f, expected] of cases) {
    it(name, () => expect(fits(j, filters(f), SINCE)).toBe(expected));
  }
});

describe('fits: arrangement and date', () => {
  it('an arrangement filter drops a job tagged with another arrangement, never one with none', () => {
    const f = filters({ arrangements: ['remote', 'hybrid'] });
    expect(fits(job({ arrangement: 'onsite' }), f, SINCE)).toBe(false);
    expect(fits(job({ arrangement: 'hybrid' }), f, SINCE)).toBe(true);
    expect(fits(job(), f, SINCE)).toBe(true);
  });

  it('a job listed before the start of the window is out; one listed at its start is in', () => {
    expect(fits(job({ listedAt: new Date(SINCE.getTime() - 1) }), filters(), SINCE)).toBe(false);
    expect(fits(job({ listedAt: SINCE }), filters(), SINCE)).toBe(true);
  });
});

describe('explain: each job carries its reasons, matched skills and what is not stated', () => {
  it('quotes the tag behind each filter met, in the order role, level, place, arrangement, posted', () => {
    const j = job({
      level: 'entry',
      yearsMin: 1,
      arrangement: 'remote',
      countries: ['*'],
      evidence: {
        role: 'Backend Developer',
        level: 'Junior',
        yearsMin: '1+ year of commercial experience',
        arrangement: 'Remote',
        countries: 'work from anywhere',
        skills: {},
      },
    });
    const { reasons } = explain(
      j,
      filters({ levels: ['entry'], countries: ['DE'], arrangements: ['remote'] }),
    );
    expect(reasons).toEqual([
      { filter: 'role', tag: 'role', value: 'backend', quote: 'Backend Developer' },
      { filter: 'level', tag: 'level', value: 'entry', quote: 'Junior' },
      { filter: 'place', tag: 'countries', value: 'anywhere', quote: 'work from anywhere' },
      { filter: 'arrangement', tag: 'arrangement', value: 'remote', quote: 'Remote' },
      { filter: 'posted', tag: 'listed', value: '2026-11-20', quote: null },
    ]);
  });

  it('a level met through the years quotes the years', () => {
    const { reasons } = explain(FIVE_YEARS, filters({ levels: ['senior'] }));
    expect(reasons).toContainEqual({
      filter: 'level',
      tag: 'years',
      value: 'senior',
      quote: '5+ years of experience',
    });
  });

  it('a place met by your countries names the ones it met', () => {
    const j = job({
      countries: ['US', 'DE', 'GB'],
      evidence: { role: 'Backend Engineer', countries: 'US, Germany or the UK', skills: {} },
    });
    const { reasons } = explain(j, filters({ countries: ['GB', 'DE'] }));
    expect(reasons).toContainEqual({
      filter: 'place',
      tag: 'countries',
      value: 'DE, GB',
      quote: 'US, Germany or the UK',
    });
  });

  it('remote with no countries is met by the arrangement tag', () => {
    const j = job({
      countries: ['US'],
      arrangement: 'remote',
      evidence: { role: 'Backend Engineer', arrangement: 'Fully remote', skills: {} },
    });
    expect(explain(j, filters({ remote: true })).reasons).toContainEqual({
      filter: 'place',
      tag: 'arrangement',
      value: 'remote',
      quote: 'Fully remote',
    });
  });

  it('a filter not given, or met only because the tag is not stated, gives no reason', () => {
    const { reasons, notStated } = explain(
      job(),
      filters({ levels: ['entry'], countries: ['DE'], arrangements: ['remote'] }),
    );
    expect(reasons.map((r) => r.filter)).toEqual(['role', 'posted']);
    expect(notStated).toEqual(['level', 'years', 'place', 'arrangement']);
  });

  it('lists only the fields that are not stated', () => {
    expect(explain(SENIOR, filters()).notStated).toEqual(['years', 'place', 'arrangement']);
    const all = job({
      level: 'mid',
      yearsMin: 3,
      arrangement: 'hybrid',
      countries: ['US'],
    });
    expect(explain(all, filters()).notStated).toEqual([]);
  });

  it('matched skills are your skills the posting names, each with its words, in the posting order', () => {
    const j = job({
      skills: ['go', 'postgresql', 'kafka'],
      evidence: {
        role: 'Backend Engineer',
        skills: { go: 'Golang', postgresql: 'PostgreSQL', kafka: 'Kafka' },
      },
    });
    expect(explain(j, filters({ skills: ['kafka', 'go', 'rust'] })).matchedSkills).toEqual([
      { name: 'go', quote: 'Golang' },
      { name: 'kafka', quote: 'Kafka' },
    ]);
  });

  it('a quote missing from the evidence is null, never made up', () => {
    const j = job({ level: 'senior', evidence: { skills: {} } });
    expect(explain(j, filters({ levels: ['senior'] })).reasons.slice(0, 2)).toEqual([
      { filter: 'role', tag: 'role', value: 'backend', quote: null },
      { filter: 'level', tag: 'level', value: 'senior', quote: null },
    ]);
  });
});
