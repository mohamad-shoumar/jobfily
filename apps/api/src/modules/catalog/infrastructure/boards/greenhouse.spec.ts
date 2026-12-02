import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEach } from '../../application/parse-each.js';
import { greenhouseSource } from './greenhouse.js';

// Recorded real responses, trimmed (see __fixtures__): the v1 GitLab recording and a live
// 2026-12-01 GET of the macrae board keep Greenhouse's {jobs, meta} wrapper; the 2026-11-28 bulk
// fetch kept only the raw postings, so that file is a plain array of postings.
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));
}

type Raw = Record<string, unknown>;
const bulk = fixture('greenhouse-postings-2026-11-28.json') as Raw[];
const lever = fixture('lever-metabase-2026-09.json');

function bulkPosting(id: number): Raw {
  const raw = bulk.find((p) => p.id === id);
  if (!raw) throw new Error(`fixture has no posting ${id}`);
  return structuredClone(raw);
}

describe('greenhouseSource.boardUrl', () => {
  it('asks the public board API for every posting with its description', () => {
    expect(greenhouseSource.boardUrl('macrae')).toBe(
      'https://boards-api.greenhouse.io/v1/boards/macrae/jobs?content=true',
    );
  });

  it('a slug cannot change the path or the query', () => {
    expect(greenhouseSource.boardUrl('a/b?x=1')).toBe(
      'https://boards-api.greenhouse.io/v1/boards/a%2Fb%3Fx%3D1/jobs?content=true',
    );
  });
});

describe('greenhouseSource.postingsFrom', () => {
  it('reads the postings inside the live {jobs, meta} response', () => {
    const postings = greenhouseSource.postingsFrom(
      fixture('greenhouse-macrae-live-2026-12-01.json'),
    );
    expect(postings).toHaveLength(2);
  });

  it('refuses a Lever response (an array), so a wrong answer never reads as an empty board', () => {
    expect(() => greenhouseSource.postingsFrom(lever)).toThrow(/jobs/);
  });

  it('refuses a response with no jobs list, instead of treating it as a board with no postings', () => {
    const response = fixture('greenhouse-macrae-live-2026-12-01.json') as Raw;
    delete response.jobs;
    expect(() => greenhouseSource.postingsFrom(response)).toThrow(/jobs/);
    expect(() => greenhouseSource.postingsFrom({ ...response, jobs: null })).toThrow(/jobs/);
    expect(() => greenhouseSource.postingsFrom(null)).toThrow(/jobs/);
  });
});

describe('greenhouseSource.parse: recorded real postings', () => {
  it('the GitLab recording parses to the fields the board gave', () => {
    const [raw] = greenhouseSource.postingsFrom(fixture('greenhouse-gitlab-2026-09.json'));
    const posting = greenhouseSource.parse(raw, 'gitlab');
    expect(posting).toMatchObject({
      ats: 'greenhouse',
      boardSlug: 'gitlab',
      externalId: '8556658002',
      url: 'https://job-boards.greenhouse.io/gitlab/jobs/8556658002',
      title: 'AI Engineer',
      locationText: 'Remote, Bangalore',
      hints: {
        remote: null,
        workplaceType: null,
        department: 'Enterprise Applications',
        employmentType: null,
        countries: [],
      },
    });
    expect(posting.postedAt?.toISOString()).toBe('2026-05-22T13:16:29.000Z');
  });

  it('the description is plain text: the twice-escaped HTML is decoded and its tags removed', () => {
    const [raw] = greenhouseSource.postingsFrom(fixture('greenhouse-gitlab-2026-09.json'));
    const text = greenhouseSource.parse(raw, 'gitlab').descriptionText;
    expect(text).toMatch(/^GitLab is the intelligent orchestration platform for DevSecOps\./);
    expect(text).not.toMatch(/<|&lt;|&quot;|&amp;/);
  });

  it('every posting of the live macrae response parses, each with its own place', () => {
    const response = fixture('greenhouse-macrae-live-2026-12-01.json');
    const { postings, failures } = parseEach(
      greenhouseSource,
      'macrae',
      greenhouseSource.postingsFrom(response),
    );
    expect(failures).toEqual([]);
    expect(postings.map((p) => [p.externalId, p.title, p.locationText])).toEqual([
      ['4000630009', 'Associate Knowledge Manager', 'New York City'],
      ['4003106009', 'Associate Knowledge Manager', 'London'],
    ]);
  });
});

describe('greenhouseSource.parse: edge cases from the 2026-11-28 fetch', () => {
  it('an entity in the title is decoded (Wolt "&amp;")', () => {
    const posting = greenhouseSource.parse(bulkPosting(8419487), 'wolt');
    expect(posting.title).toBe(
      'Manager, Tax Technology — VAT (Wolt & Deliveroo Tax Platform & Business Projects)',
    );
  });

  it('a title with a trailing space is trimmed (10a Labs)', () => {
    const posting = greenhouseSource.parse(bulkPosting(4387699009), '10alabs');
    expect(posting.title).toBe('Biosecurity & AI Safety Investigator');
  });

  it('a posting with no location name has locationText null, never a guess (getbuilt)', () => {
    const posting = greenhouseSource.parse(bulkPosting(4706517005), 'getbuilt');
    expect(posting.locationText).toBeNull();
    expect(posting.title).toBe('Client Support Representative');
  });

  it('a posting with no first_published has postedAt null: updated_at is not when it was posted (Clara)', () => {
    const raw = bulkPosting(5219531007);
    expect(raw.updated_at).toBeTruthy();
    const posting = greenhouseSource.parse(raw, 'clara');
    expect(posting.postedAt).toBeNull();
  });

  it('several places stay in the location text exactly as the board wrote them (2K)', () => {
    const posting = greenhouseSource.parse(bulkPosting(8010001003), '2k');
    expect(posting.locationText).toBe(
      'Los Angeles, California, United States; Novato, California, United States; Seattle, Washington, United States',
    );
  });

  it('a posting with no departments has department null', () => {
    const raw = bulkPosting(8010001003);
    raw.departments = [];
    expect(greenhouseSource.parse(raw, '2k').hints.department).toBeNull();
  });
});

describe('greenhouseSource.parse: refuses a posting it cannot read', () => {
  it('a posting with no id', () => {
    const raw = bulkPosting(8419487);
    delete raw.id;
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(/id/);
  });

  it('a posting with no title', () => {
    const raw = bulkPosting(8419487);
    delete raw.title;
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(/title/);
  });

  it('a posting with no link', () => {
    const raw = bulkPosting(8419487);
    delete raw.absolute_url;
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(/absolute_url/);
  });

  it('a date it cannot read is an error, not a silent null', () => {
    const raw = bulkPosting(8419487);
    raw.first_published = 'last Tuesday';
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(/first_published/);
  });

  it('a raw posting that is not an object', () => {
    expect(() => greenhouseSource.parse('8419487', 'wolt')).toThrow(
      'Greenhouse posting is not an object',
    );
  });
});

// One rule for the posting date, the same in all four adapters: a date the board leaves out (missing,
// null or "") is null; a date it gives must be in the board's own form, else the posting is refused
// with an error naming the field. parseEach then skips that one posting, and the fetch keeps its
// stored row (neither closed nor rewritten). None of the 328,234 postings of the 2026-11-28 fetch
// had an unreadable date, so the bad values below are made up, put into real postings.
describe('greenhouseSource.parse: the posting date rule', () => {
  it('first_published left out, null or empty is null', () => {
    for (const value of [undefined, null, '', '  ']) {
      const raw = bulkPosting(8419487);
      raw.first_published = value;
      expect(greenhouseSource.parse(raw, 'wolt').postedAt).toBeNull();
    }
  });

  it('first_published with its offset is read as that instant', () => {
    const raw = bulkPosting(8419487);
    raw.first_published = '2026-05-22T09:16:29-04:00';
    expect(greenhouseSource.parse(raw, 'wolt').postedAt?.toISOString()).toBe(
      '2026-05-22T13:16:29.000Z',
    );
  });

  it.each([
    'last Tuesday',
    '2026/09/25',
    '2026-05-22T09:16:29',
    '2026-05-22',
    '1',
    1779455789000,
    '2026-02-31T00:00:00Z',
  ])('first_published %j, not a real ISO date-time with an offset, is refused', (value) => {
    // "2026-05-22T09:16:29" and "2026/09/25" would be read in the server's own time zone,
    // and "2026-02-31T00:00:00Z" would roll over to 3 March.
    const raw = bulkPosting(8419487);
    raw.first_published = value;
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(
      `Greenhouse posting has an unreadable first_published: ${value}`,
    );
  });
});

// A posting's link is shown in the app as a link: a javascript: or data: URL there would run in the
// user's browser. No real posting had one (all 328,234 of the 2026-11-28 fetch were http or https), so
// the bad links below are made up, put into a real posting.
describe('greenhouseSource.parse: the posting link', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/job',
    '/jobs/8419487',
  ])('absolute_url %j, not http or https, is refused', (link) => {
    const raw = bulkPosting(8419487);
    raw.absolute_url = link;
    expect(() => greenhouseSource.parse(raw, 'wolt')).toThrow(
      'Greenhouse posting has no http(s) absolute_url',
    );
  });

  it('an http link is kept exactly as the board wrote it (bankrate, a real absolute_url)', () => {
    const raw = bulkPosting(8419487);
    raw.absolute_url = 'http://bankrate.com/careers/current-openings?gh_jid=8311739';
    expect(greenhouseSource.parse(raw, 'wolt').url).toBe(
      'http://bankrate.com/careers/current-openings?gh_jid=8311739',
    );
  });
});
