import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, type ShortlistCursor } from './cursor.js';

const CURSOR: ShortlistCursor = {
  skills: 3,
  titleWords: 4512,
  listedUs: '1763632800123456',
  id: '90210',
};

describe('the next-page cursor (keyset pagination: the last row of a page, no OFFSET)', () => {
  it('reads back exactly what was written, microseconds and bigint ids included', () => {
    expect(decodeCursor(encodeCursor(CURSOR))).toEqual(CURSOR);
    const big = { ...CURSOR, listedUs: '-31536000000000', id: '9223372036854775807' };
    expect(decodeCursor(encodeCursor(big))).toEqual(big);
  });

  it('the edges of each key read back: no skills, every skill, the largest bigint id', () => {
    for (const cursor of [
      { ...CURSOR, skills: 0, titleWords: 0 },
      { ...CURSOR, skills: 320 },
      { ...CURSOR, titleWords: 2147483647 },
      { ...CURSOR, id: '9223372036854775807' },
    ]) {
      expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    }
  });

  it('is URL-safe text', () => {
    expect(encodeCursor(CURSOR)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('anything that is not a cursor this code wrote reads as null', () => {
    const wrap = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const bad = [
      '',
      'not base64 !',
      wrap('text'),
      wrap({ skills: 1 }),
      wrap([2, 3, 4512, '1763632800123456', '90210']),
      wrap([1, 3, 4512, '1763632800123456']),
      wrap([1, 3, 4512, '1763632800123456', '90210', 'extra']),
      wrap([1, 3, 4512, '1763632800123456', '9223372036854775808']),
      Buffer.from('not json').toString('base64url'),
      wrap([1, -1, 4512, '1763632800123456', '90210']),
      wrap([1, 1.5, 4512, '1763632800123456', '90210']),
      wrap([1, 321, 4512, '1763632800123456', '90210']),
      wrap([1, 3, -1, '1763632800123456', '90210']),
      wrap([1, 3, 0.5, '1763632800123456', '90210']),
      // Over the database's integer: the query would fail instead of the request being refused.
      wrap([1, 3, 2147483648, '1763632800123456', '90210']),
      wrap([1, 3, 4512, 1763632800123456, '90210']),
      wrap([1, 3, 4512, '17636328001234560000000', '90210']),
      wrap([1, 3, 4512, '12a', '90210']),
      wrap([1, 3, 4512, '1763632800123456', '0']),
      wrap([1, 3, 4512, '1763632800123456', '-5']),
      wrap([1, 3, 4512, '1763632800123456', '99999999999999999999']),
      wrap([1, 3, 4512, '1763632800123456', 90210]),
    ];
    for (const text of bad) expect(decodeCursor(text), text).toBeNull();
  });
});
