import { tagArrangement } from './arrangement.js';
import { tagCountries } from './countries.js';
import { tagLevel } from './level.js';
import { tagRole } from './role.js';
import { tagSkills } from './skills.js';
import type { PostingTags, TaggerInput } from './types.js';
import { tagYears } from './years.js';

/**
 * The tagger: pure rules, one file per field, each returning the value and the posting's own words.
 * Fields are independent except level, which reads the years so a "10+ years" job is never "entry".
 */
export function tagPosting(input: TaggerInput): PostingTags {
  const yearsMin = tagYears(input);
  return {
    role: tagRole(input),
    level: tagLevel(input, yearsMin),
    yearsMin,
    arrangement: tagArrangement(input),
    countries: tagCountries(input),
    skills: tagSkills(input),
  };
}
