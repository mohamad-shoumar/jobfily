import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/tune-pairs.json' with { type: 'json' };
import {
  MAX_SKETCH_CHARS,
  SHINGLE_WORDS,
  SKETCH_SIZE,
  shingleHashes,
  sketchSimilarity,
  textSketch,
} from './text-sketch.js';
import { words } from './words.js';

// Real postings from the eval 5 tune split (__fixtures__/tune-pairs.json names each one).
const pairOf = (id: string) => fixture.pairs.find((p) => p.id === id)!;
const text = (id: string, side: 'a' | 'b') => pairOf(id)[side].descriptionText;

/** Exact Jaccard similarity of two texts' sets of 5-word shingles, for comparison with the sketch. */
function exactSimilarity(a: string, b: string): number {
  const x = new Set(shingleHashes(a));
  const y = new Set(shingleHashes(b));
  const shared = [...x].filter((h) => y.has(h)).length;
  return shared / (x.size + y.size - shared);
}

describe('textSketch: a fixed-size fingerprint of a posting text', () => {
  it('holds the SKETCH_SIZE smallest distinct shingle hashes, in ascending order', () => {
    const mongodb = text('pair-011', 'a');
    const all = [...new Set(shingleHashes(mongodb))].sort((x, y) => x - y);
    expect(all.length).toBeGreaterThan(SKETCH_SIZE);
    expect(textSketch(mongodb)).toEqual(all.slice(0, SKETCH_SIZE));
  });

  it('a text with fewer shingles than SKETCH_SIZE keeps all of them, each once', () => {
    const short = 'Build our API in Go. Build our API in Go. Ship it to production every day.';
    const sketch = textSketch(short);
    expect(sketch).toEqual([...new Set(shingleHashes(short))].sort((x, y) => x - y));
    // 16 words make 12 shingles; "build our api in go" comes twice.
    expect(words(short)).toHaveLength(16);
    expect(sketch).toHaveLength(11);
  });

  it('shingles are runs of five words, read case- and accent-free in any script', () => {
    expect(SHINGLE_WORDS).toBe(5);
    expect(shingleHashes('one two three four')).toEqual([]);
    expect(shingleHashes('one two three four five')).toHaveLength(1);
    expect(shingleHashes('one two three four five six')).toHaveLength(2);
    expect(textSketch('Ünë, TWO three: four five')).toEqual(textSketch('une two three four five'));
    expect(textSketch('one two three four five')).not.toEqual(textSketch('one two three four six'));
    // Toss writes in Korean: its words are read, not dropped as punctuation.
    expect(textSketch(text('pair2-033', 'a')).length).toBeGreaterThan(100);
  });

  it('a shingle hash is 32-bit FNV-1a of its words joined by one space, as a signed integer, fixed for good: stored sketches must compare with new ones', () => {
    // FNV-1a("a") is 0xe40c292c, the published test vector; as a signed 32-bit integer, -468965076.
    expect(shingleHashes('one two three four five')).toEqual([437486757]);
    expect(shingleHashes('One, two; three four five six')).toEqual([437486757, 1622303317]);
  });

  it('an empty text, or one under five words, has an empty sketch', () => {
    expect(textSketch('')).toEqual([]);
    expect(textSketch('Remote role.')).toEqual([]);
  });

  it('two copies of one text have the same sketch, whatever the spacing and case', () => {
    const a = text('pair-024', 'a');
    expect(textSketch(a.toUpperCase().replace(/ /g, '  '))).toEqual(textSketch(a));
  });

  it(`reads at most MAX_SKETCH_CHARS characters, more than ten times the longest tune posting (11,151)`, () => {
    expect(MAX_SKETCH_CHARS).toBeGreaterThanOrEqual(10 * 11_151);
    const kalshi = text('pair-271', 'a');
    const long = `${kalshi} `.repeat(Math.ceil(MAX_SKETCH_CHARS / kalshi.length) + 1);
    expect(textSketch(long)).toEqual(textSketch(long.slice(0, MAX_SKETCH_CHARS)));
    expect(textSketch(`${long.slice(0, MAX_SKETCH_CHARS)} unseen tail words here now`)).toEqual(
      textSketch(long.slice(0, MAX_SKETCH_CHARS)),
    );
  });
});

describe('sketchSimilarity: the share of shingles two texts have in common', () => {
  it('is 1 for two copies of one text, and 0 for texts with no shingle in common', () => {
    expect(
      sketchSimilarity(textSketch(text('pair-024', 'a')), textSketch(text('pair-024', 'b'))),
    ).toBe(1);
    expect(
      sketchSimilarity(textSketch(text('pair-289', 'a')), textSketch(text('pair-289', 'b'))),
    ).toBe(0);
  });

  it('is 0 when either text has no sketch: two empty texts are not copies of each other', () => {
    expect(sketchSimilarity([], [])).toBe(0);
    expect(sketchSimilarity([], textSketch(text('pair-024', 'a')))).toBe(0);
    expect(sketchSimilarity(textSketch(text('pair-024', 'a')), [])).toBe(0);
  });

  it('is exact for texts under SKETCH_SIZE shingles', () => {
    const a = 'we build the api in go and ship it every day to our customers';
    const b = 'we build the api in go and ship it every week to our customers';
    expect(sketchSimilarity(textSketch(a), textSketch(b))).toBeCloseTo(exactSimilarity(a, b), 10);
    // 14 words, 10 shingles each; the 4 that hold "day" or "week" differ: 6 shared of 14.
    expect(exactSimilarity(a, b)).toBeCloseTo(6 / 14, 10);
  });

  it('is symmetric', () => {
    const a = textSketch(text('pair-011', 'a'));
    const b = textSketch(text('pair-011', 'b'));
    expect(sketchSimilarity(a, b)).toBe(sketchSimilarity(b, a));
  });

  it.each([
    ['pair-011', 'MongoDB, two openings on one board'],
    ['pair-271', 'Kalshi SRE on Greenhouse and Ashby'],
    ['pair2-063', 'DigitalOcean, Denver and Seattle'],
    ['pair-239', 'MetroStar, one requisition in two titles'],
  ])('estimates the exact similarity of real postings within 0.03 (%s, %s)', (id) => {
    const estimate = sketchSimilarity(textSketch(text(id, 'a')), textSketch(text(id, 'b')));
    expect(Math.abs(estimate - exactSimilarity(text(id, 'a'), text(id, 'b')))).toBeLessThan(0.03);
  });

  it('counts only the SKETCH_SIZE smallest hashes of the two sketches together', () => {
    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => from + i);
    // The union's SKETCH_SIZE smallest hashes are 0..SKETCH_SIZE-1; b shares only the first half.
    const a = range(0, SKETCH_SIZE);
    const b = [
      ...range(0, SKETCH_SIZE / 2),
      ...range(10 * SKETCH_SIZE, 10 * SKETCH_SIZE + SKETCH_SIZE / 2),
    ];
    expect(sketchSimilarity(a, b)).toBe(0.5);
    // Interleaved: of the 512 smallest values together, a and b share none.
    const evens = range(0, SKETCH_SIZE).map((n) => 2 * n);
    const odds = evens.map((n) => n + 1);
    expect(sketchSimilarity(evens, odds)).toBe(0);
    // 3 shared of 5 values in all.
    expect(sketchSimilarity([1, 2, 3, 4], [2, 3, 4, 5])).toBe(3 / 5);
    expect(sketchSimilarity([-5, 2], [-5, 9])).toBe(1 / 3);
  });
});
