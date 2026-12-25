/**
 * Where the next page starts: the sort keys of the last row of this page (keyset pagination, no
 * OFFSET). The rows after it are those that sort after these keys, so a page never repeats or
 * skips a row, however many pages came before.
 */
export interface ShortlistCursor {
  /** How many of your skills the posting names. */
  skills: number;
  /** The title-word score, in thousandths (an integer, so it compares exactly). */
  titleWords: number;
  /** The listing date in microseconds since 1970, as digits: a JS Date keeps only milliseconds. */
  listedUs: string;
  /** The job id, a bigint as digits: the last tie-break. */
  id: string;
}

const VERSION = 1;
const MAX_SKILLS = 320;
/** The score is an integer in the query; a larger one would fail there. */
const MAX_TITLE_WORDS = 2147483647;
const MICROSECONDS = /^-?\d{1,18}$/;
const BIGINT_ID = /^[1-9]\d{0,18}$/;

export function encodeCursor(cursor: ShortlistCursor): string {
  const parts = [VERSION, cursor.skills, cursor.titleWords, cursor.listedUs, cursor.id];
  return Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
}

const count = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

/** The cursor in `text`, or null when it is not one this code wrote. */
export function decodeCursor(text: string): ShortlistCursor | null {
  let parts: unknown;
  try {
    parts = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || parts.length !== 5) return null;
  const [version, skills, titleWords, listedUs, id] = parts as unknown[];
  if (version !== VERSION) return null;
  if (!count(skills, MAX_SKILLS) || !count(titleWords, MAX_TITLE_WORDS)) return null;
  if (typeof listedUs !== 'string' || !MICROSECONDS.test(listedUs)) return null;
  if (typeof id !== 'string' || !BIGINT_ID.test(id) || BigInt(id) > 9223372036854775807n) {
    return null;
  }
  return { skills, titleWords, listedUs, id };
}
