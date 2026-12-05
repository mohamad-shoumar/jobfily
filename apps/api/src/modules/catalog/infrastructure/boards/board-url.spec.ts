import { describe, expect, it } from 'vitest';
import type { BoardSource } from '../../application/ports/board-source.js';
import { SLUG_SHAPES } from '../../domain/board-list.js';
import { AshbySource } from './ashby.js';
import { greenhouseSource } from './greenhouse.js';
import { leverEuSource, leverSource } from './lever.js';
import { WorkableSource } from './workable.js';

const SOURCES: [string, BoardSource][] = [
  ['greenhouse', greenhouseSource],
  ['lever', leverSource],
  ['lever (EU)', leverEuSource],
  ['ashby', new AshbySource()],
  ['workable', new WorkableSource()],
];

/** Slugs real boards use, the widest shapes included (capitals, hyphens, dots). */
const REAL = ['BOWA', 'dicefm-careers', 'metaprise.ai', 'kira-learning.com', 'mistral.ai'];

/**
 * Slugs that would change the request if they were pasted in as they are. Bare dot segments ("." and
 * "..") are left out: encoding keeps them as they are, so only the slug shapes keep them out (below).
 */
const HOSTILE = ['../x', 'x/..', 'a/b', 'a?b', 'a#b', '%2e%2e', 'a%2fb', 'a b', 'a\\b', 'a&b=c'];

const SENTINEL = 'slugsentinel';

/** The URL's parts, with the slug's own path segment taken out. */
function partsOf(url: string, slug: string) {
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/');
  const at = segments.findIndex((s) => {
    try {
      return decodeURIComponent(s) === slug;
    } catch {
      return false;
    }
  });
  return {
    origin: parsed.origin,
    search: parsed.search,
    hash: parsed.hash,
    count: segments.length,
    at,
    others: segments.filter((_, i) => i !== at),
  };
}

describe('every board reader puts the slug in its URL as one path segment', () => {
  it.each(SOURCES)(
    '%s: a real or hostile slug never changes the host, path or query',
    (_, source) => {
      const expected = partsOf(source.boardUrl(SENTINEL), SENTINEL);
      expect(expected.at).toBeGreaterThan(0);
      for (const slug of [...REAL, ...HOSTILE]) {
        expect(partsOf(source.boardUrl(slug), slug), slug).toEqual(expected);
      }
    },
  );

  it('"." and ".." would be read as a step up the path, so no slug shape accepts them', () => {
    const parsed = new URL(greenhouseSource.boardUrl('..'));
    expect(parsed.pathname).toBe('/v1/jobs');
    for (const shape of Object.values(SLUG_SHAPES)) {
      expect(shape.test('..')).toBe(false);
      expect(shape.test('.')).toBe(false);
    }
  });
});
