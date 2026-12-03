import { describe, expect, it } from 'vitest';
import iosPosting from './__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import {
  AI_FALLBACKS,
  aiPassDone,
  CODE_TAGGER_VERSION,
  codeTags,
  forStorage,
  nextUtcDay,
  sameStoredTags,
  type StoredTags,
  utcDay,
} from './stored-tags.js';
import { tagPosting } from './tag-posting.js';
import type { PostingTags, TaggerInput } from './types.js';

// A trimmed real posting (domain/tagger/__fixtures__, ios-developer-proto-town.json).
const ios: TaggerInput = {
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
};
const AI = 'code-v1+claude-haiku-5-5/prompt-v4';

function stored(overrides: Partial<StoredTags> = {}): StoredTags {
  return {
    contentHash: 'v1:aaa',
    tags: forStorage(tagPosting(ios)),
    taggerVersion: AI,
    aiPath: 'full_read',
    aiSources: null,
    aiFallback: null,
    aiFallbackDetail: null,
    ...overrides,
  };
}

const notDeveloper: PostingTags = {
  role: { value: 'not_developer', evidence: 'Account Executive' },
  level: { value: 'senior', evidence: 'Senior' },
  yearsMin: { value: 5, evidence: '5+ years' },
  arrangement: { value: 'remote', evidence: 'Remote' },
  countries: { value: ['GB'], evidence: 'London' },
  skills: [{ name: 'salesforce', evidence: 'Salesforce' }],
};

describe('forStorage: what a posting keeps of its tags', () => {
  it('a posting that is not a developer job keeps only its role tag, so its row stays small', () => {
    const kept = forStorage(notDeveloper);
    expect(kept.role).toEqual({ value: 'not_developer', evidence: 'Account Executive' });
    for (const field of ['level', 'yearsMin', 'arrangement', 'countries'] as const) {
      expect(kept[field]).toEqual({ value: 'not_stated', evidence: null });
    }
    expect(kept.skills).toEqual([]);
  });

  it('a developer posting keeps every tag as it is', () => {
    const tags = tagPosting(ios);
    expect(tags.role.value).not.toBe('not_developer');
    expect(forStorage(tags)).toEqual(tags);
  });
});

describe('codeTags: the row the daily fetch writes before any model reads the posting', () => {
  it('is the code tagger on its own, with no model pass', () => {
    const row = codeTags('v1:bbb', ios);
    expect(row).toEqual({
      contentHash: 'v1:bbb',
      tags: forStorage(tagPosting(ios)),
      taggerVersion: CODE_TAGGER_VERSION,
      aiPath: null,
      aiSources: null,
      aiFallback: null,
      aiFallbackDetail: null,
    });
  });
});

describe('sameStoredTags: a row is rewritten only when something in it changes (data rule 3)', () => {
  it('the same tags, version and fallback are the same row', () => {
    expect(sameStoredTags(stored(), stored())).toBe(true);
  });

  it('skills listed in another order are the same tags', () => {
    const a = stored({ tags: { ...notDeveloper, skills: [] } });
    const skills = [
      { name: 'swift', evidence: 'Swift' },
      { name: 'ios', evidence: 'iOS' },
    ];
    expect(
      sameStoredTags(
        { ...a, tags: { ...a.tags, skills } },
        { ...a, tags: { ...a.tags, skills: [...skills].reverse() } },
      ),
    ).toBe(true);
  });

  it.each([
    [
      'a tag value',
      { tags: { ...stored().tags, arrangement: { value: 'hybrid', evidence: 'x' } } },
    ],
    [
      "a tag's quote",
      { tags: { ...stored().tags, role: { ...stored().tags.role, evidence: 'other words' } } },
    ],
    ['a skill', { tags: { ...stored().tags, skills: [{ name: 'go', evidence: 'Go' }] } }],
    ['level', { tags: { ...stored().tags, level: { value: 'staff_plus', evidence: 'Staff' } } }],
    ['years', { tags: { ...stored().tags, yearsMin: { value: 9, evidence: '9+ years' } } }],
    ['countries', { tags: { ...stored().tags, countries: { value: ['GB'], evidence: 'UK' } } }],
    [
      'a skill quote',
      {
        tags: {
          ...stored().tags,
          skills: stored().tags.skills.map((s) => ({ ...s, evidence: `${s.evidence}!` })),
        },
      },
    ],
    ['the content hash', { contentHash: 'v1:zzz' }],
    ['the tagger version', { taggerVersion: CODE_TAGGER_VERSION }],
    ['the path', { aiPath: 'title_check_then_full_read' as const }],
    ['the field sources', { aiSources: { role: 'model' as const } }],
    ['the fallback', { aiFallback: 'model_error' as const, aiFallbackDetail: 'timed out' }],
    ["the fallback's detail", { aiFallbackDetail: 'other' }],
  ])('a different %s is a change', (_what, change) => {
    expect(sameStoredTags(stored(), stored(change as Partial<StoredTags>))).toBe(false);
  });
  it('the same field sources listed in another order are the same row', () => {
    const a = stored({ aiSources: { role: 'model', level: 'code' } });
    const b = stored({ aiSources: { level: 'code', role: 'model' } });
    expect(sameStoredTags(a, b)).toBe(true);
  });
});

describe('aiPassDone: whether a queued AI-tag job may skip the model', () => {
  it('nothing stored, or only code tags: not done', () => {
    expect(aiPassDone(null, 'v1:aaa', AI)).toBe(false);
    expect(
      aiPassDone(stored({ taggerVersion: CODE_TAGGER_VERSION, aiPath: null }), 'v1:aaa', AI),
    ).toBe(false);
  });

  it('tags from this model and prompt at this content hash: done, the model is not asked again', () => {
    expect(aiPassDone(stored(), 'v1:aaa', AI)).toBe(true);
  });

  it('tags from an older hash or another prompt version: not done', () => {
    expect(aiPassDone(stored(), 'v1:new', AI)).toBe(false);
    expect(aiPassDone(stored(), 'v1:aaa', 'code-v1+claude-haiku-5-5/prompt-v5')).toBe(false);
  });

  it('a cap deferral recorded on an AI row is asked again too', () => {
    expect(aiPassDone(stored({ aiFallback: 'over_cap' }), 'v1:aaa', AI)).toBe(false);
  });

  it('a reply that was not valid is not asked again; a failed call or a cap deferral is', () => {
    expect(aiPassDone(stored({ aiFallback: 'invalid_reply' }), 'v1:aaa', AI)).toBe(true);
    expect(aiPassDone(stored({ aiFallback: 'model_error' }), 'v1:aaa', AI)).toBe(false);
    expect(
      aiPassDone(
        stored({ taggerVersion: CODE_TAGGER_VERSION, aiPath: null, aiFallback: 'over_cap' }),
        'v1:aaa',
        AI,
      ),
    ).toBe(false);
  });

  it('the fallback reasons are exactly these three', () => {
    expect([...AI_FALLBACKS].sort()).toEqual(['invalid_reply', 'model_error', 'over_cap']);
  });
});

describe('UTC days for the daily spend cap', () => {
  it('a day is the UTC calendar date, whatever the local time zone', () => {
    expect(utcDay(new Date('2026-12-03T23:59:59.999Z'))).toBe('2026-12-03');
    expect(utcDay(new Date('2026-12-04T00:00:00.000Z'))).toBe('2026-12-04');
  });

  it('the next day starts at 00:00 UTC, also across a month and a year', () => {
    expect(nextUtcDay(new Date('2026-12-03T17:45:12Z')).toISOString()).toBe(
      '2026-12-04T00:00:00.000Z',
    );
    expect(nextUtcDay(new Date('2026-11-30T00:00:00Z')).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(nextUtcDay(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe(
      '2027-01-01T00:00:00.000Z',
    );
  });
});
