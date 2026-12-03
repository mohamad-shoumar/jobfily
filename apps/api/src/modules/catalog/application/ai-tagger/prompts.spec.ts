import { describe, expect, it } from 'vitest';
import iosPosting from '../../domain/tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { NOT_DEVELOPER, ROLES } from '../../domain/taxonomy.js';
import { readPrompt } from './prompts.js';

// A real Ashby posting (proto-town, iOS Developer); only the fixed instructions are checked here.
const { system } = readPrompt({
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
});

describe('readPrompt: the role instructions', () => {
  // With v3, two iOS postings came back as ai_engineer: mobile was named in the list of values but
  // never said what it covers.
  it.each([...ROLES, NOT_DEVELOPER])('says what %s covers', (role) => {
    expect(system).toMatch(new RegExp(`(^|[\\s(])${role}: `, 'm'));
  });
});
