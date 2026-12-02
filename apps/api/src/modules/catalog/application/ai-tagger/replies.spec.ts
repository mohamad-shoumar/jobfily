import { describe, expect, it } from 'vitest';
import recorded from './__fixtures__/deepseek-replies-2026-12-03.json' with { type: 'json' };
import { MAX_QUOTE_CHARS, MAX_SKILLS, parseReadReply, parseTitleReply } from './replies.js';

// Real replies come from __fixtures__/deepseek-replies-2026-12-03.json; the broken ones below are
// hand-edited copies of a real reply, since the model has not yet sent a broken one.
const real = () => JSON.parse(recorded.replies['ios-read'].content) as Record<string, unknown>;
const parse = (reply: unknown) => parseReadReply(JSON.stringify(reply));

describe('parseReadReply: the model reply becomes tags only through the schema', () => {
  it('a real reply is read field by field', () => {
    const tags = parseReadReply(recorded.replies['ios-read'].content)!;
    expect(tags.role).toEqual({ value: 'mobile', quote: 'iOS Developer' });
    expect(tags.yearsMin).toEqual({ value: 3, quote: '3+ years of native iOS development' });
    expect(tags.arrangement).toEqual({ value: 'not_stated', quote: null });
    expect(tags.skills).toContainEqual({ name: 'swift', quote: 'Swift' });
  });

  it('text that is not a JSON object is refused as a whole', () => {
    for (const content of ['', 'Sure!', '[1,2]', 'null', '"mobile"', '{"role":']) {
      expect(parseReadReply(content)).toBeNull();
    }
  });

  it('a value outside the fixed list makes only that field null', () => {
    const tags = parse({ ...real(), role: { value: 'senior backend', quote: 'iOS Developer' } })!;
    expect(tags.role).toBeNull();
    expect(tags.level).not.toBeNull();
  });

  it('a missing field, or a field of the wrong shape, is null', () => {
    const { level: _level, ...rest } = real();
    expect(parse(rest)!.level).toBeNull();
    expect(parse({ ...real(), arrangement: 'remote' })!.arrangement).toBeNull();
  });

  it('a missing quote reads as null (the merge then refuses a value without one)', () => {
    expect(parse({ ...real(), arrangement: { value: 'remote' } })!.arrangement).toEqual({
      value: 'remote',
      quote: null,
    });
  });

  it('years must be a whole number', () => {
    for (const value of [3.5, '3', -1]) {
      expect(parse({ ...real(), yearsMin: { value, quote: '3+ years' } })!.yearsMin).toBeNull();
    }
  });

  it('a quote longer than any real quote is refused', () => {
    const long = 'a'.repeat(MAX_QUOTE_CHARS + 1);
    expect(parse({ ...real(), role: { value: 'mobile', quote: long } })!.role).toBeNull();
  });

  it('country codes are two letters or "*"; lower case is accepted and upper-cased', () => {
    expect(parse({ ...real(), countries: { value: ['gb', 'US'], quote: 'x' } })!.countries).toEqual(
      { value: ['GB', 'US'], quote: 'x' },
    );
    for (const value of [['GBR'], ['<b>'], [], 'GB']) {
      expect(parse({ ...real(), countries: { value, quote: 'x' } })!.countries).toBeNull();
    }
  });

  it('keys the schema does not know are dropped', () => {
    const tags = parse({
      ...real(),
      sql: 'DROP TABLE jobs',
      role: { value: 'mobile', quote: 'iOS Developer', html: '<b>' },
    })!;
    expect(Object.keys(tags).sort()).toEqual(
      ['arrangement', 'countries', 'level', 'role', 'skills', 'yearsMin'].sort(),
    );
    expect(tags.role).toEqual({ value: 'mobile', quote: 'iOS Developer' });
  });

  it('skills: a list that is not a list is null; a bad item is dropped; the list is capped', () => {
    expect(parse({ ...real(), skills: 'swift' })!.skills).toBeNull();
    expect(
      parse({ ...real(), skills: [{ name: 'swift', quote: 'Swift' }, { name: '' }, 7] })!.skills,
    ).toEqual([{ name: 'swift', quote: 'Swift' }]);
    const many = Array.from({ length: MAX_SKILLS + 10 }, () => ({ name: 'swift', quote: 'Swift' }));
    expect(parse({ ...real(), skills: many })!.skills).toHaveLength(MAX_SKILLS);
  });
});

describe('parseTitleReply', () => {
  it('real replies read as developer or not_developer', () => {
    expect(parseTitleReply(recorded.replies['yes-title'].content)).toBe('developer');
    expect(parseTitleReply(recorded.replies['sales-title'].content)).toBe('not_developer');
  });

  it('"unsure" is its own answer', () => {
    expect(parseTitleReply('{"developer":"unsure"}')).toBe('unsure');
  });

  it('anything else is refused', () => {
    for (const content of ['yes', '{"developer":"maybe"}', '{"developer":true}', '{}', '']) {
      expect(parseTitleReply(content)).toBeNull();
    }
  });
});
