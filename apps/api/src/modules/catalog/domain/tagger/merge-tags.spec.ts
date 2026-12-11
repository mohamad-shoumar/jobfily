import { describe, expect, it } from 'vitest';
import posting from './__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import wayve from './__fixtures__/ml-engineer-hybrid-benefit-wayve.json' with { type: 'json' };
import { mergeTags, type ModelTags } from './merge-tags.js';
import { tagPosting } from './tag-posting.js';
import type { TaggerInput } from './types.js';

// A real Ashby posting (proto-town, iOS Developer); the code tags are the real code tagger's.
const input: TaggerInput = {
  title: posting.title,
  locationText: posting.locationText,
  descriptionText: posting.descriptionText,
};
const code = tagPosting(input);

/** What a careful model answers for this posting; each test changes what it needs. */
function model(overrides: Partial<ModelTags> = {}): ModelTags {
  return {
    role: { value: 'mobile', quote: 'iOS Developer' },
    level: { value: 'mid', quote: '3+ years of native iOS development' },
    yearsMin: { value: 3, quote: '3+ years of native iOS development' },
    arrangement: { value: 'not_stated', quote: null },
    countries: { value: 'not_stated', quote: null },
    skills: [
      { name: 'swift', quote: 'Strong Swift' },
      { name: 'SwiftUI', quote: 'SwiftUI' },
    ],
    ...overrides,
  };
}

describe('mergeTags: a model tag is kept only when its quote passes the check', () => {
  it('quoted model tags are kept as they are, with the quote as evidence', () => {
    const { tags, sources } = mergeTags(input, model(), code);
    expect(tags.role).toEqual({ value: 'mobile', evidence: 'iOS Developer' });
    expect(tags.yearsMin).toEqual({ value: 3, evidence: '3+ years of native iOS development' });
    expect(sources.role).toBe('model');
    expect(sources.yearsMin).toBe('model');
  });

  it("the model's not_stated is kept, with null evidence, even when it sent a quote", () => {
    const { tags, sources } = mergeTags(
      input,
      model({ arrangement: { value: 'not_stated', quote: 'Lockhart' } }),
      code,
    );
    expect(tags.arrangement).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.arrangement).toBe('model');
  });

  it("a quote not found in the posting falls back to the code tagger's tag for that field only", () => {
    const { tags, sources } = mergeTags(
      input,
      model({ role: { value: 'backend', quote: 'Senior Backend Engineer' } }),
      code,
    );
    expect(tags.role).toEqual(code.role);
    expect(sources.role).toBe('code');
    expect(sources.level).toBe('model');
  });

  it('years whose quote names another number fall back to the code tags', () => {
    const { tags, sources } = mergeTags(
      input,
      model({ yearsMin: { value: 5, quote: '3+ years of native iOS development' } }),
      code,
    );
    expect(tags.yearsMin).toEqual(code.yearsMin);
    expect(sources.yearsMin).toBe('code');
  });

  it('a level quoted from the posting but holding no level word or years falls back to the code tags', () => {
    const { sources } = mergeTags(
      input,
      model({ level: { value: 'senior', quote: 'iOS Developer' } }),
      code,
    );
    expect(sources.level).toBe('code');
  });

  it("a model's level below the one the title states gives way to the title", () => {
    const lead = { ...input, title: 'Lead iOS Developer' };
    const { tags, sources } = mergeTags(lead, model(), tagPosting(lead));
    expect(tags.level).toEqual({ value: 'senior', evidence: 'Lead' });
    expect(sources.level).toBe('code');
  });

  it('a value with no quote falls back to the code tags', () => {
    const { sources } = mergeTags(input, model({ level: { value: 'senior', quote: null } }), code);
    expect(sources.level).toBe('code');
  });

  it('a field the reply lacked (null) falls back to the code tags', () => {
    const { tags, sources } = mergeTags(input, model({ countries: null }), code);
    expect(tags.countries).toEqual(code.countries);
    expect(sources.countries).toBe('code');
  });

  it('with no code tags to fall back on, a failed tag is not_stated', () => {
    const { tags, sources } = mergeTags(
      input,
      model({ level: { value: 'senior', quote: 'Senior iOS Engineer' } }),
      null,
    );
    expect(tags.level).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.level).toBe('not_stated');
  });

  it('a code tag that fails the same check is never used: the field is not_stated', () => {
    const badCode = { ...code, level: { value: 'senior' as const, evidence: 'Staff Engineer' } };
    const { tags, sources } = mergeTags(input, model({ level: null }), badCode);
    expect(tags.level).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.level).toBe('not_stated');
  });
});

describe('mergeTags: skills', () => {
  it('skills come out under their registry name, each with its quote', () => {
    const { tags, sources } = mergeTags(input, model(), code);
    expect(tags.skills).toEqual([
      { name: 'swift', evidence: 'Strong Swift' },
      { name: 'swiftui', evidence: 'SwiftUI' },
    ]);
    expect(sources.skills).toBe('model');
  });

  it('a skill whose quote is not in the posting, or does not name it, is dropped', () => {
    const { tags } = mergeTags(
      input,
      model({
        skills: [
          { name: 'swift', quote: 'Strong Swift' },
          { name: 'kotlin', quote: 'Swift and Kotlin' },
          { name: 'kubernetes', quote: 'Strong Swift' },
        ],
      }),
      code,
    );
    expect(tags.skills.map((s) => s.name)).toEqual(['swift']);
  });

  it('a name the skill registry does not know is dropped (skills are stored as registry bits)', () => {
    const { tags } = mergeTags(
      input,
      model({ skills: [{ name: 'photokit', quote: 'PhotoKit' }] }),
      code,
    );
    expect(tags.skills).toEqual([]);
  });

  it('a skill name with spaces around it is still found in the registry', () => {
    const { tags } = mergeTags(
      input,
      model({ skills: [{ name: ' Swift ', quote: 'Swift' }] }),
      code,
    );
    expect(tags.skills).toEqual([{ name: 'swift', evidence: 'Swift' }]);
  });

  it('a skill named twice is kept once, with its first quote', () => {
    const { tags } = mergeTags(
      input,
      model({
        skills: [
          { name: 'swift', quote: 'Strong Swift' },
          { name: 'Swift', quote: 'Work in Swift' },
        ],
      }),
      code,
    );
    expect(tags.skills).toEqual([{ name: 'swift', evidence: 'Strong Swift' }]);
  });

  it('a reply with no usable skills list falls back to the code skills', () => {
    const { tags, sources } = mergeTags(input, model({ skills: null }), code);
    expect(tags.skills).toEqual(code.skills);
    expect(sources.skills).toBe('code');
  });

  it('a code skill whose quote fails the check is not used either', () => {
    const badCode = {
      ...code,
      skills: [...code.skills, { name: 'kubernetes', evidence: 'Swift' }],
    };
    const { tags } = mergeTags(input, model({ skills: null }), badCode);
    expect(tags.skills).toEqual(code.skills);
  });

  it('with no skills list and no code tags, there are no skills', () => {
    const { tags, sources } = mergeTags(input, model({ skills: null }), null);
    expect(tags.skills).toEqual([]);
    expect(sources.skills).toBe('not_stated');
  });
});

describe('mergeTags: arrangement and countries, where a model is often silent and the code rules are not', () => {
  // A real Ashby posting (wayve): the only arrangement words are "We operate a hybrid working model"
  // under "How we work". The code rules tag it hybrid from those words; a model that reads the line
  // as a company perk answers not_stated.
  const hybrid: TaggerInput = {
    title: wayve.title,
    locationText: wayve.locationText,
    descriptionText: wayve.descriptionText,
  };
  const hybridCode = tagPosting(hybrid);
  const silent = { value: 'not_stated' as const, quote: null };

  it("the model's not_stated gives way to a code arrangement whose quote passes the check", () => {
    expect(hybridCode.arrangement).toEqual({ value: 'hybrid', evidence: 'hybrid working model' });
    const { tags, sources } = mergeTags(hybrid, model({ arrangement: silent }), hybridCode);
    expect(tags.arrangement).toEqual(hybridCode.arrangement);
    expect(sources.arrangement).toBe('code');
  });

  it("the model's quoted arrangement still wins over a different code arrangement", () => {
    const { tags, sources } = mergeTags(
      hybrid,
      model({ arrangement: { value: 'onsite', quote: 'in our dedicated office spaces' } }),
      hybridCode,
    );
    expect(tags.arrangement).toEqual({
      value: 'onsite',
      evidence: 'in our dedicated office spaces',
    });
    expect(sources.arrangement).toBe('model');
  });

  it("a code arrangement whose quote fails the check never replaces the model's not_stated", () => {
    const badCode = {
      ...hybridCode,
      arrangement: { value: 'remote' as const, evidence: 'fully remote' },
    };
    const { tags, sources } = mergeTags(hybrid, model({ arrangement: silent }), badCode);
    expect(tags.arrangement).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.arrangement).toBe('model');
  });

  it("with no code tags (the ai-only eval), the model's not_stated stays", () => {
    const { tags, sources } = mergeTags(hybrid, model({ arrangement: silent }), null);
    expect(tags.arrangement).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.arrangement).toBe('model');
  });

  it("the model's not_stated countries give way to code countries whose quote passes the check", () => {
    expect(hybridCode.countries).toEqual({ value: ['GB'], evidence: 'London, United Kingdom' });
    const { tags, sources } = mergeTags(hybrid, model({ countries: silent }), hybridCode);
    expect(tags.countries).toEqual(hybridCode.countries);
    expect(sources.countries).toBe('code');
  });

  it("other fields keep the model's not_stated: years stay not_stated even when the code found years", () => {
    const { tags, sources } = mergeTags(
      input,
      model({ yearsMin: { value: 'not_stated', quote: null } }),
      code,
    );
    expect(code.yearsMin.value).toBe(3);
    expect(tags.yearsMin).toEqual({ value: 'not_stated', evidence: null });
    expect(sources.yearsMin).toBe('model');
  });
});
