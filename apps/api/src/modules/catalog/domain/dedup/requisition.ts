import { capped } from '../text.js';
import { MAX_TITLE_CHARS } from './title.js';
import { MAX_SKETCH_CHARS } from './text-sketch.js';

/** Ids kept per posting. No tune posting states more than one. */
export const MAX_REQUISITION_IDS = 5;

/**
 * The requisition formats found in the eval 5 tune split, and only those:
 * - in a description, a label then the id: "Req ID: 4273634028" (MongoDB), "Req ID: R3288"
 *   (Mozilla), "JR: 2026-8145" (DigitalOcean), "Job ID: TW9319" (Twitch). Up to three letters,
 *   then digits and dashes, at least three characters from the first digit, ending on a digit;
 * - in a description, a "#" number of dash-joined parts in brackets: "(#21013-18-1)" (Encora,
 *   whose two openings of one title carry "(#20788-7-86)" and "(#20788-7-64)");
 * - in a title, a number of 4 to 12 digits in brackets, "(6842)" (MetroStar), or after "#",
 *   "#3033" (Wade Trim).
 */
const IN_DESCRIPTION =
  /\b(?:req(?:uisition)?\s*id|job\s*id|jr)\s*[:#]\s*([a-z]{0,3}\d[\d-]{1,30}\d)(?!\w)|\(#(\d{1,12}(?:-\d{1,12}){1,4})\)/gi;
const IN_TITLE = /\((\d{4,12})\)|#(\d{4,12})\b/g;

/**
 * "(2026)" or "#2027" in a title, or "Job ID: 2026" in a description, is a year, not a requisition:
 * it would join a company's internships.
 */
const YEAR = /^(?:19|20)\d\d$/;

/**
 * The employer's requisition numbers a posting states, lower case, title first, each once, at most
 * MAX_REQUISITION_IDS. One requisition is one opening, whatever the title or place says (eval 5:
 * MetroStar's "III" and "Level 1, 2, 3" titles, DigitalOcean's Denver and Seattle postings).
 */
export function requisitionIds(title: string, description: string): string[] {
  const found = new Set<string>();
  for (const m of capped(title, MAX_TITLE_CHARS).matchAll(IN_TITLE)) {
    const id = m[1] ?? m[2]!;
    if (!YEAR.test(id)) found.add(id);
  }
  for (const m of capped(description, MAX_SKETCH_CHARS).matchAll(IN_DESCRIPTION)) {
    const id = (m[1] ?? m[2]!).toLowerCase();
    if (!YEAR.test(id)) found.add(id);
  }
  return [...found].slice(0, MAX_REQUISITION_IDS);
}
