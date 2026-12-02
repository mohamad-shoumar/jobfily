import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BoardSource } from '../../application/ports/board-source.js';
import { AshbySource } from './ashby.js';
import { greenhouseSource } from './greenhouse.js';
import { leverSource } from './lever.js';
import { WorkableSource } from './workable.js';

// The fetch must know which stored posting a broken one is, so a posting it cannot read is neither
// closed nor rewritten. externalIdOf reads only the id, from the recorded real board responses.

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));
}

type Raw = Record<string, unknown>;

const cases: {
  source: BoardSource;
  file: string;
  slug: string;
  idKey: string;
  titleKey: string;
}[] = [
  {
    source: greenhouseSource,
    file: 'greenhouse-macrae-live-2026-12-01.json',
    slug: 'macrae',
    idKey: 'id',
    titleKey: 'title',
  },
  {
    source: leverSource,
    file: 'lever-metabase-2026-09.json',
    slug: 'metabase',
    idKey: 'id',
    titleKey: 'text',
  },
  {
    source: new AshbySource(),
    file: 'ashby_percona.json',
    slug: 'percona',
    idKey: 'id',
    titleKey: 'title',
  },
  {
    source: new WorkableSource(),
    file: 'workable_centrapay.json',
    slug: 'centrapay',
    idKey: 'shortcode',
    titleKey: 'title',
  },
];

describe.each(cases)('$source.ats externalIdOf', ({ source, file, slug, idKey, titleKey }) => {
  const raws = () => source.postingsFrom(fixture(file)) as Raw[];

  it('reads the same id parse gives, for every recorded posting', () => {
    const all = raws();
    expect(all.length).toBeGreaterThan(0);
    for (const raw of all) {
      expect(source.externalIdOf(raw)).toBe(source.parse(raw, slug).externalId);
    }
  });

  it('still reads the id of a posting parse refuses (no title)', () => {
    const raw = structuredClone(raws()[0]!);
    const id = source.parse(raw, slug).externalId;
    delete raw[titleKey];
    expect(() => source.parse(raw, slug)).toThrow();
    expect(source.externalIdOf(raw)).toBe(id);
  });

  it('gives null, never throws, for a posting with no id or for something that is not a posting', () => {
    const raw = structuredClone(raws()[0]!);
    delete raw[idKey];
    expect(source.externalIdOf(raw)).toBeNull();
    expect(source.externalIdOf({ ...raws()[0]!, [idKey]: '' })).toBeNull();
    expect(source.externalIdOf(null)).toBeNull();
    expect(source.externalIdOf('posting')).toBeNull();
    expect(source.externalIdOf([])).toBeNull();
  });
});
