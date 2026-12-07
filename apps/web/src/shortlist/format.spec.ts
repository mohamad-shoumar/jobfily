import { describe, expect, it } from 'vitest';
import {
  formatDay,
  highlight,
  searchSentence,
  levelLine,
  loosenHints,
  placeLine,
  reasonLine,
  notStatedLine,
  type AppliedFilters,
} from './format';

describe('a row says where and how the job is', () => {
  it('names countries in words, with the arrangement first', () => {
    expect(placeLine(['DE', 'GB'], 'hybrid')).toBe('Hybrid · Germany, United Kingdom');
    expect(placeLine(['US'], null)).toBe('United States');
  });

  it('a job open to anywhere says so', () => {
    expect(placeLine(['*'], 'remote')).toBe('Remote · Anywhere');
  });

  it('a long list of countries shows three and counts the rest', () => {
    expect(placeLine(['GB', 'DE', 'NL', 'FR', 'ES'], null)).toBe(
      'United Kingdom, Germany, Netherlands and 2 more',
    );
  });

  it('nothing stated is an empty line, never a guess', () => {
    expect(placeLine([], null)).toBe('');
  });

  it('a code it cannot name is shown as given', () => {
    expect(placeLine(['ZZ'], 'onsite')).toBe('On-site · ZZ');
  });
});

describe('a row says the level', () => {
  it('by its stated level, else by the years asked for, else not at all', () => {
    expect(levelLine('senior', 6)).toBe('Senior');
    expect(levelLine('staff_plus', null)).toBe('Staff+');
    expect(levelLine(null, 3)).toBe('3+ years');
    expect(levelLine(null, 0)).toBe('No experience asked');
    expect(levelLine(null, null)).toBe('');
  });
});

describe('each reason in words, with the posting quoted', () => {
  it('names the filter and the value in plain words, and keeps the quote apart', () => {
    expect(
      reasonLine({ filter: 'role', tag: 'role', value: 'backend', quote: 'Backend Engineer' }),
    ).toEqual({ text: 'Role: Backend', quote: 'Backend Engineer' });
    expect(
      reasonLine({ filter: 'level', tag: 'level', value: 'staff_plus', quote: 'Staff' }),
    ).toEqual({ text: 'Level: Staff+', quote: 'Staff' });
  });

  it('a level met through the years says so', () => {
    expect(
      reasonLine({ filter: 'level', tag: 'years', value: 'senior', quote: '5+ years' }).text,
    ).toBe('Level: Senior (from the years asked)');
  });

  it('places are named, and "anywhere" reads as a word', () => {
    expect(
      reasonLine({ filter: 'place', tag: 'countries', value: 'DE, GB', quote: 'Berlin or London' })
        .text,
    ).toBe('Place: Germany, United Kingdom');
    expect(
      reasonLine({ filter: 'place', tag: 'countries', value: 'anywhere', quote: 'Work anywhere' })
        .text,
    ).toBe('Place: Anywhere');
    expect(
      reasonLine({ filter: 'arrangement', tag: 'arrangement', value: 'onsite', quote: 'office' })
        .text,
    ).toBe('Arrangement: On-site');
  });

  it('the listing date is a day in words and has no quote', () => {
    expect(
      reasonLine({ filter: 'posted', tag: 'listed', value: '2026-11-30', quote: null }),
    ).toEqual({ text: 'Listed: 30 Nov 2026', quote: null });
  });
});

describe('formatDay', () => {
  it('reads a date or a timestamp as its UTC day', () => {
    expect(formatDay('2026-01-02')).toBe('2 Jan 2026');
    expect(formatDay('2026-12-31T23:30:00.000Z')).toBe('31 Dec 2026');
  });

  it('a value that is not a date is shown as given', () => {
    expect(formatDay('soon')).toBe('soon');
  });
});

describe('no jobs: which filters to loosen', () => {
  const none: AppliedFilters = {
    roles: ['backend'],
    levels: [],
    countries: [],
    remote: false,
    arrangements: [],
    postedWithinDays: 30,
  };

  it('names each filter that narrows the list, the date first', () => {
    expect(
      loosenHints({
        ...none,
        levels: ['entry'],
        countries: ['JP'],
        arrangements: ['onsite'],
        postedWithinDays: 7,
      }),
    ).toEqual([
      'Listed within: pick a longer time, like 90 days.',
      'Levels: tick more levels, or none for every level.',
      'Countries: add more countries, or leave them empty for every place.',
      'Arrangement: tick more arrangements, or none.',
      'Roles: tick more roles.',
    ]);
  });

  it('remote only, with no countries, says to untick it', () => {
    expect(loosenHints({ ...none, remote: true })).toContain(
      'Place: untick "Remote jobs too" to see on-site and hybrid jobs.',
    );
  });

  it('a year is the longest window, so it is not suggested', () => {
    expect(loosenHints({ ...none, postedWithinDays: 365 }).join(' ')).not.toContain(
      'Listed within',
    );
  });

  it('with only one role over a year, it still says what to try', () => {
    expect(loosenHints({ ...none, postedWithinDays: 365 })).toEqual(['Roles: tick more roles.']);
  });
});

describe('what the posting does not state', () => {
  it('is listed in words; it never hides a job', () => {
    expect(notStatedLine(['level', 'years'])).toBe('The posting does not state: level, years.');
    expect(notStatedLine(['place', 'arrangement'])).toBe(
      'The posting does not state: place, arrangement.',
    );
  });

  it('says nothing when everything is stated', () => {
    expect(notStatedLine([])).toBe('');
  });
});

const ANY: AppliedFilters = {
  roles: ['backend'],
  levels: [],
  countries: [],
  remote: false,
  arrangements: [],
  postedWithinDays: 30,
};

describe('the search in one plain sentence, above the list', () => {
  it('names the roles, and only the filters that are set', () => {
    expect(searchSentence(ANY)).toBe('Backend jobs, anywhere, listed in the last 30 days.');
  });

  it('reads every filter in words', () => {
    expect(
      searchSentence({
        roles: ['software_engineer', 'backend', 'ai_engineer'],
        levels: ['entry', 'mid'],
        countries: ['DE', 'GB'],
        remote: true,
        arrangements: ['remote', 'hybrid'],
        postedWithinDays: 7,
      }),
    ).toBe(
      'Software engineer, backend or AI engineer jobs, entry or mid level, remote or hybrid, in Germany or United Kingdom, or remote, listed in the last 7 days.',
    );
  });

  it('remote with no countries is any remote job; one day is a day', () => {
    expect(searchSentence({ ...ANY, remote: true, postedWithinDays: 1 })).toBe(
      'Backend jobs, remote anywhere, listed in the last day.',
    );
  });

  it('says which skills come first, since they only order the list', () => {
    expect(searchSentence({ ...ANY, skills: ['Go', 'PostgreSQL'] })).toBe(
      'Backend jobs, anywhere, listed in the last 30 days. Jobs naming Go or PostgreSQL come first.',
    );
  });
});

describe("the posting's words, with the quotes behind its tags marked", () => {
  it('marks each quote where it appears, ignoring case', () => {
    expect(highlight('We hire in Germany. Fully remote within the EU.', ['fully remote'])).toEqual([
      { text: 'We hire in Germany. ', mark: false },
      { text: 'Fully remote', mark: true },
      { text: ' within the EU.', mark: false },
    ]);
  });

  it('marks several quotes, each once, in the order they appear', () => {
    expect(highlight('a b c b', ['c', 'b'])).toEqual([
      { text: 'a ', mark: false },
      { text: 'b', mark: true },
      { text: ' ', mark: false },
      { text: 'c', mark: true },
      { text: ' b', mark: false },
    ]);
  });

  it('a quote not in the text, or empty, marks nothing', () => {
    expect(highlight('plain text', ['missing', ''])).toEqual([{ text: 'plain text', mark: false }]);
  });

  it('overlapping quotes keep the first one found', () => {
    expect(highlight('fully remote role', ['fully remote', 'remote role'])).toEqual([
      { text: 'fully remote', mark: true },
      { text: ' role', mark: false },
    ]);
  });
});
