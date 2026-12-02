import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEach } from '../../application/parse-each.js';
import { MAX_HTML_CHARS } from '../../domain/text.js';
import { leverEuSource, leverSource } from './lever.js';

// Recorded real responses (see __fixtures__). A Lever response is a bare array of postings, so the
// recorded Metabase board, the live 2026-12-01 GET of the EU peppy board and the 2026-11-28 bulk
// postings are all whole responses.
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));
}

type Raw = Record<string, unknown>;
const bulk = fixture('lever-postings-2026-11-28.json') as Raw[];
const peppy = fixture('lever-peppy-eu-live-2026-12-01.json') as Raw[];
const greenhouse = fixture('greenhouse-macrae-live-2026-12-01.json');

function posting(list: Raw[], id: string): Raw {
  const raw = list.find((p) => p.id === id);
  if (!raw) throw new Error(`fixture has no posting ${id}`);
  return structuredClone(raw);
}

describe('leverSource.boardUrl', () => {
  it('asks the global postings API in JSON mode', () => {
    expect(leverSource.boardUrl('metabase')).toBe(
      'https://api.lever.co/v0/postings/metabase?mode=json',
    );
  });

  it('an EU board is asked on api.eu.lever.co, the URL the live peppy response came from', () => {
    expect(leverEuSource.boardUrl('peppy')).toBe(
      'https://api.eu.lever.co/v0/postings/peppy?mode=json',
    );
    expect(leverEuSource.ats).toBe('lever');
  });

  it('a slug cannot change the path or the query', () => {
    expect(leverSource.boardUrl('a/b?x=1')).toBe(
      'https://api.lever.co/v0/postings/a%2Fb%3Fx%3D1?mode=json',
    );
  });
});

describe('leverSource.postingsFrom', () => {
  it('reads the bare array Lever answers with', () => {
    expect(leverEuSource.postingsFrom(peppy)).toHaveLength(2);
  });

  it('refuses a Greenhouse {jobs} response, so a wrong answer never reads as an empty board', () => {
    expect(() => leverSource.postingsFrom(greenhouse)).toThrow(/array/);
  });

  it('refuses a response that is not an array', () => {
    expect(() => leverSource.postingsFrom(null)).toThrow(/array/);
    expect(() => leverSource.postingsFrom({})).toThrow(/array/);
  });
});

describe('leverSource.parse: recorded real postings', () => {
  it('the live EU peppy posting parses to the fields the board gave', () => {
    const parsed = leverEuSource.parse(
      posting(peppy, 'ff1eb9e2-5f9b-4f57-825b-e4b15f2f3875'),
      'peppy',
    );
    expect(parsed).toMatchObject({
      ats: 'lever',
      boardSlug: 'peppy',
      externalId: 'ff1eb9e2-5f9b-4f57-825b-e4b15f2f3875',
      url: 'https://jobs.eu.lever.co/peppy/ff1eb9e2-5f9b-4f57-825b-e4b15f2f3875',
      title: 'Commercial Counsel',
      locationText: 'UK',
      hints: {
        remote: null,
        workplaceType: 'remote',
        department: 'Business Operations',
        employmentType: 'Full-time, Remote',
        countries: ['GB'],
      },
    });
    expect(parsed.postedAt?.toISOString()).toBe(new Date(1794338429515).toISOString());
  });

  it('a posting with no commitment has employmentType null (peppy Partnerships Manager)', () => {
    const parsed = leverEuSource.parse(
      posting(peppy, 'a1f67b93-d8b4-4a5c-80b3-45a6f1ca4eeb'),
      'peppy',
    );
    expect(parsed.hints.employmentType).toBeNull();
    expect(parsed.hints.workplaceType).toBe('hybrid');
  });

  it('the description joins descriptionPlain, each list heading with its items, and additionalPlain', () => {
    const parsed = leverEuSource.parse(
      posting(peppy, 'a1f67b93-d8b4-4a5c-80b3-45a6f1ca4eeb'),
      'peppy',
    );
    const lines = parsed.descriptionText.split('\n');
    expect(lines[0]).toMatch(
      /^Hey! Thanks for taking the time to read through one of our open roles/,
    );
    expect(lines).toContain('What will a day in the life of our Partnerships Manager look like?');
    // a heading ending in non-breaking spaces is cleaned like any other line
    expect(lines).toContain('Still looking for more intel?');
    expect(lines).toContain('Equality & Diversity');
    expect(parsed.descriptionText).not.toMatch(/<li>|<div>|&nbsp;/);
    // a list's items follow its own heading
    const heading = lines.indexOf('Our dream Partnerships Manager will have:');
    expect(lines.slice(heading + 1, heading + 3)).toEqual([
      'The "Must-Haves":',
      // an <li> wrapping a <p> keeps its "- ", like every other list item
      expect.stringMatching(/^- 3–5 years' commercial experience: partnerships/),
    ]);
  });

  it('every posting of the recorded Metabase board parses', () => {
    const response = fixture('lever-metabase-2026-09.json');
    const { postings, failures } = parseEach(
      leverSource,
      'metabase',
      leverSource.postingsFrom(response),
    );
    expect(failures).toEqual([]);
    expect(postings.map((p) => [p.title, p.locationText])).toEqual([
      ['Analytics Engineer', 'Remote-North & South America'],
      ['CI Engineer', 'Global Remote'],
    ]);
  });
});

describe('leverSource.parse: edge cases from the 2026-11-28 fetch', () => {
  it('a title is text, not HTML: "<HR>" in it is kept, not stripped as a tag (Onboarded)', () => {
    const parsed = leverSource.parse(
      posting(bulk, 'd34a0398-5ae8-4661-bd2a-0a6b6ea8cc17'),
      'onboarded',
    );
    expect(parsed.title).toBe('Forward Deployed <HR> Engineer');
  });

  it('an entity in the title is decoded (Yassir "&amp;")', () => {
    const parsed = leverSource.parse(
      posting(bulk, 'cfe5c62e-e9a6-448e-9b02-1b561bafe737'),
      'Yassir',
    );
    expect(parsed.title).toBe('Chargé(e) Administration, Achats & Moyens Généraux');
    expect(parsed.hints.countries).toEqual(['MA']);
  });

  it('a posting with no location has locationText null, never a guess (ROH)', () => {
    const parsed = leverSource.parse(posting(bulk, '1223f194-59e5-4e77-b6e3-734fc7653b8c'), 'ROH');
    expect(parsed.locationText).toBeNull();
  });

  it('every place of a multi-place posting is kept, in the board order (1inch)', () => {
    const parsed = leverSource.parse(
      posting(bulk, 'e1d3b43d-4208-4bbe-a4b0-2115037e3874'),
      '1inch',
    );
    expect(parsed.locationText).toBe('Poland; UK; Portugal');
    expect(parsed.hints.department).toBe('Operations');
  });

  it('an empty descriptionPlain falls back to the HTML description, so the intro is not lost (100ms)', () => {
    const parsed = leverSource.parse(
      posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de'),
      '100ms',
    );
    const lines = parsed.descriptionText.split('\n');
    expect(lines[0]).toBe(
      '100ms builds AI agents that automate patient access in US healthcare: benefits verification, prior authorization and referral intake for specialty pharmacies.',
    );
    expect(lines).toContain("What you'll do");
    expect(lines).toContain(
      '- Have 2-3 years in recruitment, ideally at a startup or product company',
    );
  });

  it('workplaceType "unspecified" and country null read as not given (90 Seconds)', () => {
    const parsed = leverSource.parse(
      posting(bulk, '89dcd3c2-ab51-467e-9a7f-423e928c7b18'),
      '90seconds',
    );
    expect(parsed.hints.workplaceType).toBeNull();
    expect(parsed.hints.countries).toEqual([]);
    expect(parsed.locationText).toBe('Globally');
  });

  it('plain text is kept as written: a literal "<link>" is not taken for a tag (CIC)', () => {
    const parsed = leverSource.parse(posting(bulk, '2d313196-b9b2-4248-90fa-0c9c03b17579'), 'cic');
    expect(parsed.descriptionText.split('\n')).toContain(
      'Want to know more? Our companion document, More About the Founder’s Associate - AI Orchestration & Media Role <link>, offers a candid picture of the work and what success looks like. We encourage interested candidates to read it before applying.',
    );
  });
});

describe('leverSource.parse: refuses a posting it cannot read', () => {
  it('a posting with no id', () => {
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    delete raw.id;
    expect(() => leverSource.parse(raw, '100ms')).toThrow(/id/);
  });

  it('a posting with no title', () => {
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    delete raw.text;
    expect(() => leverSource.parse(raw, '100ms')).toThrow(/text/);
  });

  it('a posting with no link', () => {
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    delete raw.hostedUrl;
    expect(() => leverSource.parse(raw, '100ms')).toThrow(/hostedUrl/);
  });

  it('a date it cannot read is an error, not a silent null', () => {
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    raw.createdAt = 'yesterday';
    expect(() => leverSource.parse(raw, '100ms')).toThrow(/createdAt/);
  });
});

// One rule for the posting date, the same in all four adapters: a date the board leaves out (missing,
// null or "") is null; a date it gives must be in the board's own form, else the posting is refused
// with an error naming the field. parseEach then skips that one posting, and the fetch keeps its
// stored row (neither closed nor rewritten). None of the 328,234 postings of the 2026-11-28 fetch
// had an unreadable date, so the bad values below are made up, put into real postings.
describe('leverSource.parse: the posting date rule', () => {
  const real = () => posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');

  it('createdAt left out, null or empty is null', () => {
    for (const value of [undefined, null, '', '  ']) {
      const raw = real();
      raw.createdAt = value;
      expect(leverSource.parse(raw, '100ms').postedAt).toBeNull();
    }
  });

  it('createdAt in epoch milliseconds is read as that instant', () => {
    const raw = real();
    raw.createdAt = 1779455789000;
    expect(leverSource.parse(raw, '100ms').postedAt?.toISOString()).toBe(
      '2026-05-22T13:16:29.000Z',
    );
  });

  it.each(['yesterday', '2026/09/25', '2026-05-22T13:16:29Z', '1779455789000', Number.NaN, 1e20])(
    'createdAt %j, not epoch milliseconds, is refused',
    (value) => {
      const raw = real();
      raw.createdAt = value;
      expect(() => leverSource.parse(raw, '100ms')).toThrow(
        `Lever posting has an unreadable createdAt: ${value}`,
      );
    },
  );
});

// A posting's link is shown in the app as a link: a javascript: or data: URL there would run in the
// user's browser. No real posting had one (all 328,234 of the 2026-11-28 fetch were http or https), so
// the bad links below are made up, put into a real posting.
describe('leverSource.parse: the posting link', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/job',
    '/jobs/8419487',
  ])('hostedUrl %j, not http or https, is refused', (link) => {
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    raw.hostedUrl = link;
    expect(() => leverSource.parse(raw, '100ms')).toThrow('Lever posting has no http(s) hostedUrl');
  });
});

describe('leverSource.parse: the length of a description', () => {
  it('the joined description is cut at MAX_HTML_CHARS, like any HTML description', () => {
    // Lever's plain fields skip htmlToText's cap. The longest real one in the 2026-11-28 fetch is
    // 18,393 chars (mistplay); this one is made up, put into a real posting.
    const raw = posting(bulk, '2397e0a2-d88c-47c9-afeb-663397fbf1de');
    raw.descriptionPlain = 'a'.repeat(MAX_HTML_CHARS);
    raw.additionalPlain = 'b'.repeat(1000);
    const text = leverSource.parse(raw, '100ms').descriptionText;
    expect(text).toHaveLength(MAX_HTML_CHARS);
    expect(text).not.toContain('b');
  });
});
