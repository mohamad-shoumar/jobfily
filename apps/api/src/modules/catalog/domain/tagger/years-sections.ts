/**
 * Which description lines sit under a "preferred" heading ("Nice to have", "Bonus Points...",
 * "Preferred Qualifications"). Years there are not requirements (LABELLING: preferred-only).
 *
 * Headings are matched liberally and the preferred section ends conservatively (only at a line that
 * clearly starts a new section), because a missed end costs a stated figure while a missed start
 * would invent one.
 */
export const BULLET = /^\s*(?:[-•*·▪◦–—]|\d{1,2}[.)]\s)/u;
/** "Bonus" only opens a heading ("Bonus Points...", "Bonus:"); later in a line it is pay ("Sign-On Bonus"). */
const PREFERRED_HEAD =
  /^\W*bonus\b|\b(?:prefer(?:red|ence)|nice[- ]to[- ]haves?|pluses|a plus|good to have|extra credit|stand out|optional)\b/iu;
/** "Desired" is the main list in some postings and the preferred one in others. */
const DESIRED_HEAD = /\b(?:desired|desirable)\b/iu;
const REQUIRED_HEAD =
  /\b(?:requirements?|required|qualifications|must[- ]haves?|minimum|basic)\b/iu;
/** Longer lines are prose; the longest real heading seen is 9 words. */
const MAX_HEADING_WORDS = 12;

const words = (line: string) => line.trim().split(/\s+/u);

/** A short line that is not a list item or a sentence ("Bonus Points..." is a heading). */
function headingLike(line: string): boolean {
  return (
    !BULLET.test(line) && !/(?<!\.)\.\s*$/u.test(line) && words(line).length <= MAX_HEADING_WORDS
  );
}

/** Reads as the start of a new section: "What We Offer", "LOCATION", "Here's the deal:". */
function startsSection(line: string): boolean {
  if (line.trim().endsWith(':')) return true;
  return words(line)
    .filter((word) => word.length > 3)
    .every((word) => /^\p{Lu}/u.test(word));
}

export function preferredLines(lines: readonly string[]): boolean[] {
  const headings = lines.map(headingLike);
  const hasRequiredHeading = lines.some(
    (line, i) => headings[i] === true && REQUIRED_HEAD.test(line) && !PREFERRED_HEAD.test(line),
  );
  let inPreferred = false;
  return lines.map((line, i) => {
    if (headings[i] === true) {
      if (PREFERRED_HEAD.test(line) || (hasRequiredHeading && DESIRED_HEAD.test(line))) {
        inPreferred = true;
      } else if (startsSection(line)) {
        inPreferred = false;
      }
    }
    return inPreferred;
  });
}
