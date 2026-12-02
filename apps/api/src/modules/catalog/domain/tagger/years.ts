import type { Tagged } from '../taxonomy.js';
import { notStated } from './not-stated.js';
import type { TaggerInput } from './types.js';
import { type YearsAsk, yearsAsks } from './years-mentions.js';
import { preferredLines } from './years-sections.js';

/**
 * Required years of experience: the largest figure the posting asks for, outside preferred sections.
 * The largest, because the overall figure is above one skill's ("5+ years of data science, 2+ of
 * AWS") and the Bachelor's path is above the Master's (decision 4); each figure is the low end of its
 * range. Not stated when nothing reads as a requirement.
 */
export function tagYears(input: TaggerInput): Tagged<number> {
  const lines = input.descriptionText.split('\n');
  const preferred = preferredLines(lines);
  let best: YearsAsk | null = null;
  for (const [i, line] of lines.entries()) {
    if (preferred[i] === true) continue;
    for (const ask of yearsAsks(line)) {
      if (best === null || ask.value > best.value) best = ask;
    }
  }
  return best === null ? notStated() : { value: best.value, evidence: best.evidence };
}
