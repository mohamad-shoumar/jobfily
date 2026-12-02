import { describe, expect, it } from 'vitest';
import type { ParsedPosting } from '../domain/posting.js';
import type { BoardSource } from './ports/board-source.js';
import { parseEach } from './parse-each.js';

// A tiny in-test source: parseEach is under test here, not any real adapter.
const source: BoardSource = {
  ats: 'greenhouse',
  boardUrl: (slug) => `https://example.test/${slug}`,
  postingsFrom: (r) => r as unknown[],
  externalIdOf: (raw) => (raw as { id?: string }).id ?? null,
  parse(raw, slug) {
    const r = raw as { id?: string; title?: string };
    if (!r.id) throw new Error('posting has no id');
    return {
      ats: 'greenhouse',
      boardSlug: slug,
      externalId: r.id,
      url: `u/${r.id}`,
      title: r.title ?? '',
      locationText: null,
      descriptionText: '',
      postedAt: null,
      hints: {
        remote: null,
        workplaceType: null,
        department: null,
        employmentType: null,
        countries: [],
      },
    } satisfies ParsedPosting;
  },
};

describe('parseEach', () => {
  it('one broken posting costs only itself: the others are still parsed', () => {
    const result = parseEach(source, 'acme', [
      { id: '1', title: 'A' },
      { title: 'no id' },
      { id: '3', title: 'C' },
    ]);
    expect(result.postings.map((p) => p.externalId)).toEqual(['1', '3']);
    expect(result.failures).toEqual([{ index: 1, reason: 'posting has no id' }]);
  });

  it('a board with no postings gives no postings and no failures', () => {
    expect(parseEach(source, 'acme', [])).toEqual({ postings: [], failures: [] });
  });
});
