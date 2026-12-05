import { describe, expect, it } from 'vitest';
import { csvFields, MAX_COMPANY_LENGTH, parseBoardList, SLUG_SHAPES } from './board-list.js';

const file = (...lines: string[]) => ['ats,slug,company', ...lines].join('\n');

const rowsOf = (text: string) => {
  const list = parseBoardList(text);
  if (!list.ok) throw new Error(list.reason);
  return list;
};

describe('csvFields: one line of a CSV file', () => {
  it('splits on commas and keeps empty fields', () => {
    expect(csvFields('a,b,c')).toEqual(['a', 'b', 'c']);
    expect(csvFields('a,,c')).toEqual(['a', '', 'c']);
    expect(csvFields('a,b,')).toEqual(['a', 'b', '']);
    expect(csvFields(',')).toEqual(['', '']);
    expect(csvFields('')).toEqual(['']);
    expect(csvFields('one')).toEqual(['one']);
  });

  it('a quoted field may hold commas, and "" inside it is one quote', () => {
    expect(csvFields('lever,acme,"Acme, Inc."')).toEqual(['lever', 'acme', 'Acme, Inc.']);
    expect(csvFields('"a ""b"" c",d')).toEqual(['a "b" c', 'd']);
    expect(csvFields('"",x')).toEqual(['', 'x']);
    expect(csvFields('x,""')).toEqual(['x', '']);
    expect(csvFields('"x"')).toEqual(['x']);
    expect(csvFields('"a,b",c')).toEqual(['a,b', 'c']);
  });

  it('drops spaces around a quoted field, keeps the ones inside it, and keeps a bare field as it is', () => {
    expect(csvFields(' "a, b " ,c')).toEqual(['a, b ', 'c']);
    expect(csvFields('x, "y" ')).toEqual(['x', 'y']);
    expect(csvFields(' x , y')).toEqual([' x ', ' y']);
  });

  it('refuses a quote that does not close, text after a closing quote, or a quote inside a bare field', () => {
    expect(csvFields('a,"b')).toBeNull();
    expect(csvFields('a,"b""')).toBeNull();
    expect(csvFields('"a"b,c')).toBeNull();
    expect(csvFields('a,b"c')).toBeNull();
    expect(csvFields('"a" b,c')).toBeNull();
    expect(csvFields('a,"b" c')).toBeNull();
    expect(csvFields('"')).toBeNull();
  });
});

describe('the slug shape of each job site, checked against real boards', () => {
  it.each([
    [
      'greenhouse',
      [
        'gitlab',
        'anthropic',
        'digitalocean98',
        'd3',
        'a',
        // Real boards that answer and were refused by the earlier, lower-case-only shape.
        'dicefm-careers',
        'walleyecapital-external-students',
        'nova-cat-clinic',
        'tubescience-labs',
        'BOWA',
        // Real boards with an underscore in their name.
        'tutor_com',
        'edged_global',
      ],
    ],
    [
      'lever',
      [
        'metabase',
        'Burro',
        'CYE',
        'dempseyuniform-2',
        'smart-working-solutions',
        // Real boards with a dot in their name.
        'metaprise.ai',
        'qwello.eu',
        'kira-learning.com',
        'aisle_and_abroad',
      ],
    ],
    [
      'ashby',
      [
        'openai',
        'mistral.ai',
        'Astro-Mechanica',
        'GigaML',
        'deaa6ad2-d184-436b-b69e-17f761da1d94',
        '42dot',
      ],
    ],
    ['workable', ['centrapay', 'wati-dot-i-o', 'zaincash-jordan']],
  ] as const)('%s accepts its real slugs', (ats, slugs) => {
    for (const slug of slugs) expect(SLUG_SHAPES[ats].test(slug), slug).toBe(true);
  });

  it.each([
    ['greenhouse', ['-gitlab', '_gitlab', 'git.lab', 'a b', '', 'x'.repeat(101)]],
    ['lever', ['-metabase', '.metabase', '_metabase', 'meta base', '', 'x'.repeat(101)]],
    ['ashby', ['.openai', '-openai', '_openai', 'open ai', 'open/ai', '', 'x'.repeat(101)]],
    ['workable', ['-centrapay', 'centra.pay', 'centra pay', '_centrapay', '', 'x'.repeat(101)]],
  ] as const)('%s refuses what is not its shape', (ats, slugs) => {
    for (const slug of slugs) expect(SLUG_SHAPES[ats].test(slug), slug).toBe(false);
  });

  it('every site takes letters of both cases, digits and hyphens', () => {
    for (const shape of Object.values(SLUG_SHAPES)) {
      for (const slug of ['acme', 'Acme', 'ACME-labs-2', '42'])
        expect(shape.test(slug), slug).toBe(true);
    }
  });

  it('no site takes a slug that could leave its place in the URL: slash, space, ?, #, %, .. or a leading dot', () => {
    const hostile = [
      '..',
      '.',
      '../x',
      'x/..',
      'a..b',
      'a/b',
      'a\\b',
      'a?b',
      'a#b',
      'a%2fb',
      '%2e%2e',
      'a b',
      'a\tb',
      'a\nb',
      'a&b',
      'a=b',
      'a+b',
      'a:b',
      '.hidden',
      'café',
    ];
    for (const [ats, shape] of Object.entries(SLUG_SHAPES))
      for (const slug of hostile) expect(shape.test(slug), `${ats}: ${slug}`).toBe(false);
  });

  it('allows 100 characters, not 101', () => {
    for (const shape of Object.values(SLUG_SHAPES)) {
      expect(shape.test('a'.repeat(100))).toBe(true);
      expect(shape.test('a'.repeat(101))).toBe(false);
    }
  });
});

describe('parseBoardList: a CSV file of boards to load', () => {
  it('reads each line as a board, with its line number', () => {
    expect(
      rowsOf(file('greenhouse,examplerobotics,Example Robotics', 'lever,Acme-Labs,Acme Labs')),
    ).toEqual({
      ok: true,
      rows: [
        {
          line: 2,
          ats: 'greenhouse',
          slug: 'examplerobotics',
          company: 'Example Robotics',
          region: 'global',
        },
        { line: 3, ats: 'lever', slug: 'Acme-Labs', company: 'Acme Labs', region: 'global' },
      ],
      rejected: [],
    });
  });

  it('every job site the readers support', () => {
    const list = rowsOf(
      file('greenhouse,a1,A', 'ashby,mistral.ai,B', 'lever,c-3,C', 'workable,d-4,D'),
    );
    expect(list.rows.map((r) => r.ats)).toEqual(['greenhouse', 'ashby', 'lever', 'workable']);
  });

  it('trims spaces around fields, reads the ats in any case, and keeps a quoted company with commas', () => {
    expect(rowsOf(file(' Greenhouse , examplerobotics ,"Example, Inc." ')).rows).toEqual([
      {
        line: 2,
        ats: 'greenhouse',
        slug: 'examplerobotics',
        company: 'Example, Inc.',
        region: 'global',
      },
    ]);
  });

  it('refuses a bad line with its number and reason, and reads the rest', () => {
    const list = rowsOf(
      file(
        'bamboohr,acme,Acme',
        'greenhouse,ac/me,Acme',
        'lever,acme,',
        'lever,acme,  ',
        'greenhouse,examplerobotics,Example Robotics',
        'ashby,examplerobotics,Example Robotics',
        'greenhouse,examplerobotics,Example Robotics again',
        'lever,acme',
        'lever,acme,Acme,extra',
        'lever,acme,"Acme',
      ),
    );
    expect(list.rows).toEqual([
      {
        line: 6,
        ats: 'greenhouse',
        slug: 'examplerobotics',
        company: 'Example Robotics',
        region: 'global',
      },
      {
        line: 7,
        ats: 'ashby',
        slug: 'examplerobotics',
        company: 'Example Robotics',
        region: 'global',
      },
    ]);
    expect(list.rejected).toEqual([
      { line: 2, reason: 'unknown ats "bamboohr" (one of greenhouse, ashby, lever, workable)' },
      { line: 3, reason: '"ac/me" is not a greenhouse slug' },
      { line: 4, reason: 'the company is empty' },
      { line: 5, reason: 'the company is empty' },
      { line: 8, reason: 'greenhouse/examplerobotics is already on line 6' },
      { line: 9, reason: 'expected 3 fields (ats,slug,company), got 2' },
      { line: 10, reason: 'expected 3 fields (ats,slug,company), got 4' },
      { line: 11, reason: 'a quoted field is not closed properly' },
    ]);
  });

  it('a company name may be 200 characters, not 201', () => {
    const list = rowsOf(
      file(
        `lever,a,${'x'.repeat(MAX_COMPANY_LENGTH)}`,
        `lever,b,${'x'.repeat(MAX_COMPANY_LENGTH + 1)}`,
      ),
    );
    expect(list.rows.map((r) => r.slug)).toEqual(['a']);
    expect(list.rejected).toEqual([
      { line: 3, reason: 'the company is longer than 200 characters' },
    ]);
  });

  it('the same slug on two job sites is two boards; the same board twice is refused', () => {
    const list = rowsOf(file('lever,acme,Acme', 'workable,acme,Acme', 'lever,acme,Acme'));
    expect(list.rows.map((r) => `${r.ats}/${r.slug}`)).toEqual(['lever/acme', 'workable/acme']);
    expect(list.rejected).toEqual([{ line: 4, reason: 'lever/acme is already on line 2' }]);
  });

  it('skips blank lines, reads Windows line ends, and ignores a byte order mark', () => {
    const list = rowsOf(
      '\uFEFFats,slug,company\r\n\r\nlever,acme,Acme\r\n   \r\nlever,beta,Beta\r\n',
    );
    expect(list.rows).toEqual([
      { line: 3, ats: 'lever', slug: 'acme', company: 'Acme', region: 'global' },
      { line: 5, ats: 'lever', slug: 'beta', company: 'Beta', region: 'global' },
    ]);
    expect(list.rejected).toEqual([]);
  });

  it('a header with spaces or capitals is the same header', () => {
    expect(parseBoardList('ATS, Slug ,Company\nlever,acme,Acme').ok).toBe(true);
  });

  it('a file with another first line reads nothing', () => {
    for (const text of ['', 'slug,ats,company\nlever,acme,Acme', 'lever,acme,Acme', 'ats,slug']) {
      expect(parseBoardList(text)).toEqual({
        ok: false,
        reason: 'the first line must be "ats,slug,company" or "ats,slug,company,region"',
      });
    }
  });

  it('a file with only its header reads no boards', () => {
    expect(parseBoardList('ats,slug,company\n')).toEqual({ ok: true, rows: [], rejected: [] });
  });
});

describe('parseBoardList: the optional region column', () => {
  const regional = (...lines: string[]) => ['ats,slug,company,region', ...lines].join('\n');

  it('reads a fourth column, region: empty is global, eu is a Lever board hosted in the EU', () => {
    expect(
      rowsOf(
        regional('lever,peppy,Peppy,eu', 'lever,metabase,Metabase,', 'greenhouse,gitlab,GitLab,'),
      ),
    ).toEqual({
      ok: true,
      rows: [
        { line: 2, ats: 'lever', slug: 'peppy', company: 'Peppy', region: 'eu' },
        { line: 3, ats: 'lever', slug: 'metabase', company: 'Metabase', region: 'global' },
        { line: 4, ats: 'greenhouse', slug: 'gitlab', company: 'GitLab', region: 'global' },
      ],
      rejected: [],
    });
  });

  it('reads the region in any case and with spaces around it', () => {
    expect(rowsOf(regional('lever,peppy,Peppy, EU ', 'lever,acme,"Acme, Inc.",  ')).rows).toEqual([
      { line: 2, ats: 'lever', slug: 'peppy', company: 'Peppy', region: 'eu' },
      { line: 3, ats: 'lever', slug: 'acme', company: 'Acme, Inc.', region: 'global' },
    ]);
  });

  it('refuses eu for a job site with no EU host, and a region it does not know, with the reason', () => {
    const list = rowsOf(
      regional(
        'greenhouse,gitlab,GitLab,eu',
        'ashby,mistral.ai,Mistral AI,eu',
        'workable,centrapay,Centrapay,eu',
        'lever,peppy,Peppy,us',
        'lever,peppy,Peppy,global',
        'lever,peppy,Peppy,eu',
      ),
    );
    expect(list.rows).toEqual([
      { line: 7, ats: 'lever', slug: 'peppy', company: 'Peppy', region: 'eu' },
    ]);
    expect(list.rejected).toEqual([
      { line: 2, reason: 'region "eu" is only for Lever boards (api.eu.lever.co)' },
      { line: 3, reason: 'region "eu" is only for Lever boards (api.eu.lever.co)' },
      { line: 4, reason: 'region "eu" is only for Lever boards (api.eu.lever.co)' },
      {
        line: 5,
        reason: 'unknown region "us" (leave it empty, or eu for a Lever board in the EU)',
      },
      {
        line: 6,
        reason: 'unknown region "global" (leave it empty, or eu for a Lever board in the EU)',
      },
    ]);
  });

  it('with the region header, every line has four fields', () => {
    const list = rowsOf(regional('lever,peppy,Peppy', 'lever,peppy,Peppy,eu,extra'));
    expect(list.rows).toEqual([]);
    expect(list.rejected).toEqual([
      { line: 2, reason: 'expected 4 fields (ats,slug,company,region), got 3' },
      { line: 3, reason: 'expected 4 fields (ats,slug,company,region), got 5' },
    ]);
  });

  it('without the region header, a fourth field is refused as before', () => {
    expect(rowsOf(file('lever,peppy,Peppy,eu')).rejected).toEqual([
      { line: 2, reason: 'expected 3 fields (ats,slug,company), got 4' },
    ]);
  });

  it('one board in two regions is still one board: the second line is refused', () => {
    const list = rowsOf(regional('lever,peppy,Peppy,eu', 'lever,peppy,Peppy,'));
    expect(list.rows.map((r) => r.region)).toEqual(['eu']);
    expect(list.rejected).toEqual([{ line: 3, reason: 'lever/peppy is already on line 2' }]);
  });

  it('a header with spaces or capitals is the same header; a region header with more columns is not', () => {
    expect(parseBoardList('ATS, Slug ,Company , Region\nlever,acme,Acme,eu').ok).toBe(true);
    expect(parseBoardList('ats,slug,company,region,extra\nlever,acme,Acme,eu,x')).toEqual({
      ok: false,
      reason: 'the first line must be "ats,slug,company" or "ats,slug,company,region"',
    });
  });
});
