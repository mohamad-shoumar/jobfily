import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatDay,
  formatMoment,
  highlight,
  searchSentence,
  levelLine,
  loosenHints,
  placeLine,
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

describe('formatDay', () => {
  it('reads a date or a timestamp as its UTC day', () => {
    expect(formatDay('2026-01-02')).toBe('2 Jan 2026');
    expect(formatDay('2026-12-31T23:30:00.000Z')).toBe('31 Dec 2026');
  });

  it('a value that is not a date is shown as given', () => {
    expect(formatDay('soon')).toBe('soon');
  });
});

describe('formatMoment', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads a moment as the day it was where the user is', () => {
    const evening = '2026-12-11T01:30:00.000Z';
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(formatMoment(evening)).toBe('10 Dec 2026');
    vi.stubEnv('TZ', 'Pacific/Auckland');
    expect(formatMoment('2026-12-31T19:00:00.000Z')).toBe('1 Jan 2027');
    vi.stubEnv('TZ', 'UTC');
    expect(formatMoment(evening)).toBe('11 Dec 2026');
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

  it('keeps the capitals of a name that has them inside', () => {
    expect(searchSentence({ ...ANY, roles: ['backend', 'devops_platform_sre'] })).toBe(
      'Backend or DevOps, platform, SRE jobs, anywhere, listed in the last 30 days.',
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

  it('a quote marks whole words only: "Go" is not in "goal", nor "Git" in "GitLab"', () => {
    // greenhouse:spacex:8763489002 and greenhouse:soft2bet:5035583101 in evals/tagger/tune.json.
    const goal = 'with the ultimate goal of enabling human life on Mars.';
    expect(highlight(goal, ['Go'])).toEqual([{ text: goal, mark: false }]);
    const pipelines = 'writing Helm and GitLab CI pipelines';
    expect(highlight(pipelines, ['Git', 'Helm'])).toEqual([
      { text: 'writing ', mark: false },
      { text: 'Helm', mark: true },
      { text: ' and GitLab CI pipelines', mark: false },
    ]);
    expect(highlight('JavaScript and Java', ['Java'])).toEqual([
      { text: 'JavaScript and ', mark: false },
      { text: 'Java', mark: true },
    ]);
    expect(highlight('C++ and C# at Cala', ['C'])).toEqual([
      { text: 'C++ and C# at Cala', mark: false },
    ]);
  });

  it('a short quote matches as it is written: "US" is not "Us"', () => {
    // ashby:horizon3ai:2f20ccd7-cdeb-44c0-8aef-3981be23602f in evals/tagger/tune.json.
    const about = 'Get to Know Us Horizon3 is a fast-growing, remote cybersecurity company';
    expect(highlight(about, ['US'])).toEqual([{ text: about, mark: false }]);
  });

  it('a quote ending in a sign, or in a script with no spaces between words, is still marked', () => {
    expect(highlight('C++, C# and .NET', ['C#', '.NET']).filter((p) => p.mark)).toEqual([
      { text: 'C#', mark: true },
      { text: '.NET', mark: true },
    ]);
    expect(highlight('소속 서버 개발자도 있어요', ['서버 개발자'])).toContainEqual({
      text: '서버 개발자',
      mark: true,
    });
  });

  it('a letter whose small form is longer (the Turkish "İ") does not move the marks after it', () => {
    expect(highlight('İstanbul, İzmir: Python', ['python'])).toEqual([
      { text: 'İstanbul, İzmir: ', mark: false },
      { text: 'Python', mark: true },
    ]);
  });

  it('overlapping quotes keep the first one found', () => {
    expect(highlight('fully remote role', ['fully remote', 'remote role'])).toEqual([
      { text: 'fully remote', mark: true },
      { text: ' role', mark: false },
    ]);
  });
});
