import { describe, expect, it } from 'vitest';
import { toSkillBits } from '../skills/index.js';
import iosPosting from '../tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { codeTags } from '../tagger/stored-tags.js';
import { NOT_DEVELOPER, NOT_STATED } from '../taxonomy.js';
import { jobTags, tagEvidence } from './job-tags.js';

// The trimmed real Ashby proto-town "iOS Developer" posting (2026-11-28 bulk fetch), tagged by the
// code rules: mobile, mid, 3 years, US, and five skills, each quoting the posting.
const ios = codeTags('v1:ios', {
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
});

describe("jobTags: a job's tags are its lead posting's tags, copied whole", () => {
  it('copies every tag, its words and the tagger version from the one posting', () => {
    const tags = jobTags(ios)!;
    expect(tags).toEqual({
      role: 'mobile',
      level: 'mid',
      yearsMin: 3,
      arrangement: null,
      countries: ['US'],
      skills: ['ios', 'swift', 'swiftui', 'firebase', 'supabase'],
      skillBits: toSkillBits(['ios', 'swift', 'swiftui', 'firebase', 'supabase']),
      evidence: {
        role: 'iOS',
        level: "3+ years of native iOS development, at least one app you've shipped publicly",
        yearsMin: "3+ years of native iOS development, at least one app you've shipped publicly",
        arrangement: null,
        countries: 'Lockhart',
        skills: {
          ios: 'iOS',
          swift: 'Swift',
          swiftui: 'SwiftUI',
          firebase: 'Firebase',
          supabase: 'Supabase',
        },
      },
      taggerVersion: 'code-v1',
    });
  });

  it('the skill bits are written from the skill names by the one function', () => {
    const tags = jobTags(ios)!;
    expect(tags.skillBits).toBe(toSkillBits(tags.skills));
    expect(tags.skillBits).toHaveLength(320);
  });

  it("keeps a model read's tagger version, so the job says which rules and model made its tags", () => {
    const version = 'code-v1+claude-haiku-5-5/prompt-v4';
    expect(jobTags({ ...ios, taggerVersion: version })?.taggerVersion).toBe(version);
  });

  it('a retired or unknown skill is left out of names, bits and words alike', () => {
    const tags = jobTags({
      ...ios,
      tags: {
        ...ios.tags,
        skills: [
          { name: 'swift', evidence: 'Swift' },
          { name: 'jira', evidence: 'Jira' }, // retired in skills.json
          { name: 'not-a-skill', evidence: 'whatever' },
        ],
      },
    })!;
    expect(tags.skills).toEqual(['swift']);
    expect(tags.skillBits).toBe(toSkillBits(['swift']));
    expect(tags.evidence.skills).toEqual({ swift: 'Swift' });
  });

  it('a skill named twice, or by an alias, is kept once under its canonical name', () => {
    const tags = jobTags({
      ...ios,
      tags: {
        ...ios.tags,
        skills: [
          { name: 'swift', evidence: 'Swift' },
          { name: 'Swift', evidence: 'swift' },
        ],
      },
    })!;
    expect(tags.skills).toEqual(['swift']);
    expect(tags.evidence.skills).toEqual({ swift: 'Swift' });
  });

  it('"not stated" is stored as null, and countries as an empty list', () => {
    const tags = jobTags({
      ...ios,
      tags: {
        ...ios.tags,
        level: { value: NOT_STATED, evidence: null },
        yearsMin: { value: NOT_STATED, evidence: null },
        countries: { value: NOT_STATED, evidence: null },
      },
    })!;
    expect(tags).toMatchObject({ level: null, yearsMin: null, countries: [] });
    expect(tags.evidence).toMatchObject({ level: null, yearsMin: null, countries: null });
  });

  it('a posting that is not a developer job gives no job tags', () => {
    expect(
      jobTags({ ...ios, tags: { ...ios.tags, role: { value: NOT_DEVELOPER, evidence: 'Sales' } } }),
    ).toBeNull();
  });

  it('a posting whose role is not stated gives no job tags: a job never gets a made-up role', () => {
    expect(
      jobTags({ ...ios, tags: { ...ios.tags, role: { value: NOT_STATED, evidence: null } } }),
    ).toBeNull();
  });
});

describe('tagEvidence: the words behind each tag, one key per tag', () => {
  it('posting_tags and jobs store the same shape', () => {
    expect(tagEvidence(ios.tags)).toEqual(jobTags(ios)!.evidence);
  });
});
