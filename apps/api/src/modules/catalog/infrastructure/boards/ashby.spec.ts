import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AshbySource } from './ashby.js';

/*
 * Fixtures (trimmed copies of real responses, descriptions cut short):
 * - ashby_percona.json: live GET of api.ashbyhq.com/posting-api/job-board/percona on 2026-12-01, wrapper kept.
 * - ashby_postings.json: raw postings from the 2026-11-28 bulk fetch (tessera-labs, magic.dev, 0g, 42dot).
 * - workable_centrapay.json: a real Workable response, used here only as the wrong shape.
 */
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

type Raw = Record<string, unknown>;
const percona = () => fixture('ashby_percona.json') as { apiVersion: string; jobs: Raw[] };
const bulk = () => fixture('ashby_postings.json') as Raw[];
const byId = (raws: Raw[], prefix: string): Raw => {
  const raw = raws.find((r) => String(r.id).startsWith(prefix));
  if (!raw) throw new Error(`fixture has no posting ${prefix}`);
  return raw;
};

const source = new AshbySource();

describe('AshbySource.boardUrl', () => {
  it('asks the public posting API for one board, with compensation', () => {
    expect(source.boardUrl('percona')).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/percona?includeCompensation=true',
    );
  });
});

describe('AshbySource.postingsFrom', () => {
  it('returns every listed posting of a recorded board response', () => {
    const ids = source.postingsFrom(percona()).map((r) => (r as Raw).id);
    expect(ids).toEqual([
      '99ee2a07-7925-4b8e-9b3c-fb5e43cacc50',
      'd49c11d8-3762-4c2b-8bc5-a7a84c74e6d6',
      '48b4e7c4-4f8c-4696-add9-e35ab0701964',
    ]);
  });

  it('drops a posting with isListed false: it is hidden from the public board', () => {
    // No real isListed:false exists in 65,013 bulk postings or the live response; this flips the flag on a real one.
    const response = percona();
    response.jobs[1]!.isListed = false;
    const ids = source.postingsFrom(response).map((r) => (r as Raw).id);
    expect(ids).not.toContain('d49c11d8-3762-4c2b-8bc5-a7a84c74e6d6');
    expect(ids).toHaveLength(2);
  });

  it("refuses Workable's response: it has jobs but is not Ashby's shape", () => {
    expect(() => source.postingsFrom(fixture('workable_centrapay.json'))).toThrow(/ashby/i);
  });

  it('refuses a bare array of postings (the stored bulk format, not an API response)', () => {
    expect(() => source.postingsFrom(bulk())).toThrow(/ashby/i);
  });

  it('refuses an empty body', () => {
    expect(() => source.postingsFrom(null)).toThrow(/ashby/i);
  });
});

describe('AshbySource.parse', () => {
  it('reads a remote posting with several locations into our words', () => {
    const posting = source.parse(percona().jobs[0], 'percona');
    expect(posting).toEqual({
      ats: 'ashby',
      boardSlug: 'percona',
      externalId: '99ee2a07-7925-4b8e-9b3c-fb5e43cacc50',
      url: 'https://jobs.ashbyhq.com/percona/99ee2a07-7925-4b8e-9b3c-fb5e43cacc50',
      title: 'PostgreSQL Database Support Engineer - EMEA (Remote)',
      locationText: 'EMEA / Bucharest / Dublin / UK / Warsaw / Lisbon / Frankfurt / Paris',
      descriptionText: expect.any(String),
      postedAt: new Date('2026-07-24T09:08:01.643Z'),
      hints: {
        remote: true,
        workplaceType: 'Remote',
        department: 'GLOBAL SERVICES',
        employmentType: 'FullTime',
        countries: ['Romania', 'Ireland', 'UK', 'Poland', 'Portugal', 'Germany', 'France'],
      },
    });
  });

  it('turns the description HTML into plain lines: no non-breaking spaces, no empty lines', () => {
    const text = source.parse(percona().jobs[0], 'percona').descriptionText;
    expect(text.split('\n')[0]).toMatch(/^Percona Support is a global, elite team of engineers/);
    expect(text).toContain('What you’ll be doing…');
    expect(text).not.toContain(String.fromCharCode(160));
    expect(text).not.toMatch(/\n\s*\n/);
  });

  it('keeps the posting’s own case and list items: descriptionPlain upper-cases headings', () => {
    const text = source.parse(byId(bulk(), 'bad819ef'), '42dot').descriptionText;
    expect(text.split('\n')).toContain('About the Team & Mission');
    expect(text).not.toContain('ABOUT THE TEAM');
    expect(text.split('\n')).toContain(
      '- API Gateway, 서비스 간 연동 구조를 이해하고, 외부 트래픽 흐름에 맞춘 보안 정책 및 접근 제어 로직을 개발합니다.',
    );
  });

  it('keeps isRemote and workplaceType null when Ashby leaves them null, never false', () => {
    const { hints } = source.parse(percona().jobs[1], 'percona');
    expect(hints.remote).toBeNull();
    expect(hints.workplaceType).toBeNull();
  });

  it('a remote posting keeps its office city as the location text', () => {
    const posting = source.parse(percona().jobs[2], 'percona');
    expect(posting.locationText).toBe('Budapest');
    expect(posting.hints.remote).toBe(true);
    expect(posting.hints.countries).toEqual(['Hungary']);
  });

  it('carries isRemote true next to workplaceType Hybrid as given: Ashby sets both on every hybrid job', () => {
    const { hints, locationText } = source.parse(byId(bulk(), 'bad819ef'), '42dot');
    expect(hints).toMatchObject({
      remote: true,
      workplaceType: 'Hybrid',
      countries: ['South Korea'],
    });
    expect(locationText).toBe('Pangyo (Software Dream Center), South Korea');
  });

  it('decodes an HTML entity in the title', () => {
    const posting = source.parse(byId(bulk(), 'd6bb6f9f'), 'tessera-labs');
    expect(posting.title).toBe('Oracle Principal Pre-Sales & Delivery Architect');
    expect(posting.locationText).toBe('Remote in the U.S.');
    expect(posting.hints.countries).toEqual(['United States']);
  });

  it('keeps a title that only looks like an HTML tag: it is the real title, not markup', () => {
    expect(source.parse(byId(bulk(), 'ebb6992d'), 'magic.dev').title).toBe(
      '<insert-job-you-excel-at/>',
    );
  });

  it('trims the spaces around a title', () => {
    expect(source.parse(byId(bulk(), 'f215ac30'), '0g').title).toBe('AI Platform Engineer');
  });

  it('a posting with no address gives no countries rather than a guess', () => {
    const posting = source.parse(byId(bulk(), 'f215ac30'), '0g');
    expect(posting.locationText).toBe('China');
    expect(posting.hints.countries).toEqual([]);
  });

  it('a posting with no publishedAt has no date, never the fetch time or an Invalid Date', () => {
    // No real posting lacks publishedAt (65,013 checked); this removes it from a real one.
    const raw = { ...percona().jobs[0] };
    delete raw.publishedAt;
    expect(source.parse(raw, 'percona').postedAt).toBeNull();
  });

  it('refuses a posting with no id, naming the field', () => {
    // Made from a real posting with its id removed: parse must throw so parseEach skips only this one.
    const raw = { ...percona().jobs[0] };
    delete raw.id;
    expect(() => source.parse(raw, 'percona')).toThrow('Ashby posting has no readable id');
  });
});

describe('AshbySource.boardUrl: the slug', () => {
  it('a slug cannot change the path or the query', () => {
    expect(source.boardUrl('a/b?x=1')).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/a%2Fb%3Fx%3D1?includeCompensation=true',
    );
  });
});

// One rule for the posting date, the same in all four adapters: a date the board leaves out (missing,
// null or "") is null; a date it gives must be in the board's own form, else the posting is refused
// with an error naming the field. parseEach then skips that one posting, and the fetch keeps its
// stored row (neither closed nor rewritten). None of the 328,234 postings of the 2026-11-28 fetch
// had an unreadable date, so the bad values below are made up, put into real postings.
describe('AshbySource.parse: the posting date rule', () => {
  it('publishedAt left out, null or empty is null', () => {
    for (const value of [undefined, null, '', '  ']) {
      const raw: Raw = { ...percona().jobs[0], publishedAt: value };
      expect(source.parse(raw, 'percona').postedAt).toBeNull();
    }
  });

  it('publishedAt with its offset is read as that instant', () => {
    const raw: Raw = { ...percona().jobs[0], publishedAt: '2026-07-24T11:08:01.643+02:00' };
    expect(source.parse(raw, 'percona').postedAt).toEqual(new Date('2026-07-24T09:08:01.643Z'));
  });

  it.each([
    'last Tuesday',
    '2026/09/25',
    '2026-07-24T09:08:01.643',
    '2026-07-24',
    '1',
    '2026-02-31T00:00:00Z',
  ])('publishedAt %j, not a real ISO date-time with an offset, is refused', (value) => {
    // "2026/09/25", "2026-07-24T09:08:01.643" and "1" would be read in the server's time zone,
    // and "2026-02-31T00:00:00Z" would roll over to 3 March.
    const raw: Raw = { ...percona().jobs[0], publishedAt: value };
    expect(() => source.parse(raw, 'percona')).toThrow(
      `Ashby posting has an unreadable publishedAt: ${value}`,
    );
  });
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
  ])('jobUrl %j, not http or https, is refused', (link) => {
    const raw = { ...percona().jobs[0] } as Raw;
    raw.jobUrl = link;
    expect(() => source.parse(raw, 'percona')).toThrow('Ashby posting has no http(s) jobUrl');
  });
});
