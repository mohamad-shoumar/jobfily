import { type Level, NOT_STATED, type Tagged } from '../taxonomy.js';
import { askedLevel } from './level-asks.js';
import { RANK, type StatedLevel, titleLevel } from './level-words.js';
import { notStated } from './not-stated.js';
import type { TaggerInput } from './types.js';

/** R3 brackets with fixed edges: entry 0-1, mid 2-4, senior 5-7, staff_plus 8+ years. */
export function levelOfYears(years: number): Level {
  if (years <= 1) return 'entry';
  if (years <= 4) return 'mid';
  if (years <= 7) return 'senior';
  return 'staff_plus';
}

/**
 * The level: a title word, else a level the description asks for, set against the required years.
 * Years one bracket above the words win ("Intermediate", 7+ years); otherwise the words do, so a
 * "Senior" or "Lead" job is never shown as mid (LABELLING, level). It reads the years tagYears
 * already found, so the two can't disagree.
 */
export function tagLevel(input: TaggerInput, years: Tagged<number>): Tagged<Level> {
  const stated = titleLevel(input.title) ?? askedLevel(input.descriptionText);
  const fromYears: StatedLevel | null =
    years.value === NOT_STATED || years.evidence === null
      ? null
      : { level: levelOfYears(years.value), evidence: years.evidence };
  const chosen =
    stated !== null && fromYears !== null
      ? RANK[fromYears.level] - RANK[stated.level] === 1
        ? fromYears
        : stated
      : (stated ?? fromYears);
  return chosen === null ? notStated() : { value: chosen.level, evidence: chosen.evidence };
}
