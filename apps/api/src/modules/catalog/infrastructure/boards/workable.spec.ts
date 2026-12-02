import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WorkableSource } from './workable.js';

/*
 * Fixtures (trimmed copies of real responses, descriptions cut short):
 * - workable_centrapay.json: live GET of apply.workable.com/api/v1/widget/accounts/centrapay?details=true
 *   on 2026-12-01, wrapper kept. Workable lists one row per location: 99E31D4406 is four rows.
 * - workable_postings.json: raw postings from the 2026-11-28 Workable fetch (valsoft-corp, commonai, mydbsync).
 * - ashby_percona.json: a real Ashby response, used here only as the wrong shape.
 */
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

type Raw = Record<string, unknown>;
const centrapay = () => fixture('workable_centrapay.json') as { name: string; jobs: Raw[] };
const bulk = () => fixture('workable_postings.json') as Raw[];
const byCode = (raws: unknown[], code: string): unknown => {
  const raw = raws.find((r) => (r as Raw).shortcode === code);
  if (!raw) throw new Error(`fixture has no posting ${code}`);
  return raw;
};

const source = new WorkableSource();

describe('WorkableSource.boardUrl', () => {
  it('asks the public widget API for one account, with descriptions', () => {
    expect(source.boardUrl('centrapay')).toBe(
      'https://apply.workable.com/api/v1/widget/accounts/centrapay?details=true',
    );
  });
});

describe('WorkableSource.postingsFrom', () => {
  it('folds the rows Workable repeats per location into one posting per shortcode', () => {
    const raws = source.postingsFrom(centrapay());
    expect(raws.map((r) => (r as Raw).shortcode)).toEqual([
      '299CA18440',
      '6BEE98C4C2',
      '99E31D4406',
    ]);
  });

  it("refuses Ashby's response: it has jobs but is not Workable's shape", () => {
    expect(() => source.postingsFrom(fixture('ashby_percona.json'))).toThrow(/workable/i);
  });

  it('refuses a bare array of postings (the stored bulk format, not an API response)', () => {
    expect(() => source.postingsFrom(bulk())).toThrow(/workable/i);
  });

  it('refuses an empty body', () => {
    expect(() => source.postingsFrom(null)).toThrow(/workable/i);
  });
});

describe('WorkableSource.parse', () => {
  it('reads a posting listed in four places as one posting naming every place', () => {
    const raw = byCode(source.postingsFrom(centrapay()), '99E31D4406');
    expect(source.parse(raw, 'centrapay')).toEqual({
      ats: 'workable',
      boardSlug: 'centrapay',
      externalId: '99E31D4406',
      url: 'https://apply.workable.com/j/99E31D4406',
      title: 'Intermediate Infrastructure Engineer',
      locationText:
        'New Zealand / Auckland, New Zealand / Wellington, Wellington Region, New Zealand / Christchurch, Canterbury Region, New Zealand',
      descriptionText: expect.any(String),
      postedAt: new Date('2026-09-25T00:00:00.000Z'),
      hints: {
        remote: true,
        workplaceType: null,
        department: 'Technology',
        employmentType: 'Full-time',
        countries: ['New Zealand'],
      },
    });
  });

  it('an on-site posting has remote false and its city once, not "Auckland, Auckland"', () => {
    const posting = source.parse(byCode(centrapay().jobs, '299CA18440'), 'centrapay');
    expect(posting.locationText).toBe('Auckland, New Zealand');
    expect(posting.hints.remote).toBe(false);
  });

  it('a remote posting with no city gives the country alone', () => {
    const posting = source.parse(byCode(centrapay().jobs, '6BEE98C4C2'), 'centrapay');
    expect(posting.locationText).toBe('New Zealand');
    expect(posting.hints).toMatchObject({ remote: true, countries: ['New Zealand'] });
  });

  it('keeps locations Workable marks hidden: they still say where the job is', () => {
    const posting = source.parse(byCode(bulk(), 'C3AE620215'), 'valsoft-corp');
    expect(posting.locationText).toBe('Germany / France / Netherlands / Portugal');
    expect(posting.hints.countries).toEqual(['Germany', 'France', 'Netherlands', 'Portugal']);
  });

  it('dates a posting by published_on, not created_at (commonai: created Nov 2025, published Apr 2026)', () => {
    const posting = source.parse(byCode(bulk(), '34F41728EE'), 'commonai');
    expect(posting.postedAt).toEqual(new Date('2026-04-28T00:00:00.000Z'));
    expect(posting.hints.department).toBeNull();
  });

  it('turns the description HTML into lines: list items stay one line each, &nbsp; paragraphs go', () => {
    const lines = source
      .parse(byCode(bulk(), '9DA2519626'), 'mydbsync')
      .descriptionText.split('\n');
    expect(lines.slice(0, 3)).toEqual([
      'You',
      'Are passionate about technology, wake up every morning to experiment, learn and develop new solutions!',
      'You Will',
    ]);
    expect(lines).toContain(
      '- Develop and expand our portfolio to support most popular Cloud apps (200+)',
    );
  });

  it('a posting with no published_on has no date, never an Invalid Date', () => {
    // No real posting lacks published_on (2,816 checked); this removes it from a real one.
    const raw = { ...(byCode(bulk(), '34F41728EE') as Raw) };
    delete raw.published_on;
    expect(source.parse(raw, 'commonai').postedAt).toBeNull();
  });

  it('refuses a posting with no shortcode, naming the field', () => {
    // Made from a real posting with its shortcode removed.
    const raw = { ...(byCode(bulk(), '34F41728EE') as Raw) };
    delete raw.shortcode;
    expect(() => source.parse(raw, 'commonai')).toThrow(
      'Workable posting has no readable shortcode',
    );
  });
});

describe('WorkableSource.boardUrl: the slug', () => {
  it('a slug cannot change the path or the query', () => {
    expect(source.boardUrl('a/b?x=1')).toBe(
      'https://apply.workable.com/api/v1/widget/accounts/a%2Fb%3Fx%3D1?details=true',
    );
  });
});

// One rule for the posting date, the same in all four adapters: a date the board leaves out (missing,
// null or "") is null; a date it gives must be in the board's own form, else the posting is refused
// with an error naming the field. parseEach then skips that one posting, and the fetch keeps its
// stored row (neither closed nor rewritten). None of the 328,234 postings of the 2026-11-28 fetch
// had an unreadable date, so the bad values below are made up, put into real postings.
describe('WorkableSource.parse: the posting date rule', () => {
  const real = () => ({ ...(byCode(bulk(), '34F41728EE') as Raw) });

  it('published_on left out, null or empty is null', () => {
    for (const value of [undefined, null, '', '  ']) {
      expect(source.parse({ ...real(), published_on: value }, 'commonai').postedAt).toBeNull();
    }
  });

  it.each(['2026/09/25', '2026-9-25', '25/09/2026', '2026-02-31', '2026-04-28T00:00:00Z', 'soon'])(
    'published_on %j, not a real YYYY-MM-DD day, is refused',
    (value) => {
      // "2026-02-31" would roll over to 3 March.
      expect(() => source.parse({ ...real(), published_on: value }, 'commonai')).toThrow(
        `Workable posting has an unreadable published_on: ${value}`,
      );
    },
  );
});

// A posting's link is shown in the app as a link: a javascript: or data: URL there would run in the
// user's browser. No real posting had one (all 328,234 of the 2026-11-28 fetch were http or https), so
// the bad links below are made up, put into a real posting.
describe('source.parse: the posting link', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/job',
    '/jobs/8419487',
  ])('url %j, not http or https, is refused', (link) => {
    const raw = { ...(byCode(bulk(), '34F41728EE') as Raw) };
    raw.url = link;
    expect(() => source.parse(raw, 'commonai')).toThrow('Workable posting has no http(s) url');
  });
});
