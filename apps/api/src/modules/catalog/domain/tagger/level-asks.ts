import { LEVEL_WORD, lowestWordLevel, RANK, type StatedLevel } from './level-words.js';

/**
 * A level the description asks for in so many words (decision 7): "We're looking for a Senior ...",
 * "As a Senior engineer you ...", "Position level: Senior", "mid-level individual contributor role",
 * "from Graduate to Senior". A mention of senior colleagues ("Senior Software Engineers work in ...")
 * is not an ask. Several asks take the lowest (decision 8).
 */
const W = `(?<![\\p{L}\\p{N}])${LEVEL_WORD}(?![\\p{L}\\p{N}])`;
const ASKS: readonly RegExp[] = [
  new RegExp(
    `\\b(?:looking for|seeking|searching for|open to hiring|(?:are|['’]re) hiring)\\s+(?:an?\\s+)?(?:(?:experienced|talented|skilled|passionate|motivated|exceptional)\\s+)?${W}(?:\\s*\\/\\s*${W})?`,
    'giu',
  ),
  new RegExp(`(?:^|[.!?]\\s+)As an?\\s+${W}`, 'gimu'),
  new RegExp(
    `\\b(?:position|job|role|seniority|career|experience) level\\s*:\\s*[^\\n.,;]{1,40}`,
    'giu',
  ),
  new RegExp(
    `${W}[- ]level\\s+(?:candidates?|applicants?|roles?|positions?|individual contributor|engineers?|developers?|hires?)\\b`,
    'giu',
  ),
  new RegExp(`\\bfrom\\s+${W}\\s+to\\s+${W}`, 'giu'),
  new RegExp(
    `${W}\\s+(?:and|or|to|&)\\s+${W}\\s+(?:levels?|candidates?|roles?|engineers?|developers?)\\b`,
    'giu',
  ),
];

export function askedLevel(description: string): StatedLevel | null {
  let best: StatedLevel | null = null;
  for (const ask of ASKS) {
    for (const match of description.matchAll(ask)) {
      const phrase = match[0].replace(/^[.!?\s]+/u, '');
      const stated = lowestWordLevel(phrase);
      if (stated === null) continue;
      const found = { level: stated.level, evidence: phrase };
      if (best === null || RANK[found.level] < RANK[best.level]) best = found;
    }
  }
  return best;
}
