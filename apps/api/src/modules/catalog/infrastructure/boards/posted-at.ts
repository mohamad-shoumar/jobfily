/**
 * The posting date, one rule for every adapter:
 * - a date the board leaves out (missing, null or "") is null: the posting is kept, undated;
 * - a date it gives must be in the board's own form, else the posting is refused with an error
 *   naming the field. parseEach skips only that posting, and the fetch keeps its stored row.
 *
 * Why refuse rather than null: a date in another form means the board changed its format, and a
 * refusal shows up in the fetch's parse failures instead of quietly undating every posting. Why
 * one exact form per board rather than whatever `new Date` accepts: `new Date("2026/09/25")` and
 * `new Date("2026-05-22T09:16:29")` are read in the server's own time zone, and
 * `new Date("2026-02-31")` rolls over to 3 March. In the 2026-11-28 fetch every one of the 328,234
 * postings matched its board's form.
 */

/** "2026-05-22T09:16:29-04:00", "2026-07-24T09:08:01.643+00:00", "...Z": a date-time with an offset. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function leftOut(value: unknown): boolean {
  return (
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
  );
}

function refused(board: string, field: string, value: unknown): Error {
  return new Error(`${board} posting has an unreadable ${field}: ${String(value)}`);
}

function valid(date: Date): boolean {
  return !Number.isNaN(date.getTime());
}

/** An ISO 8601 date-time with its offset (Greenhouse first_published, Ashby publishedAt). */
export function dateTimeWithOffset(value: unknown, board: string, field: string): Date | null {
  if (leftOut(value)) return null;
  const date = typeof value === 'string' && DATE_TIME.test(value) ? new Date(value) : null;
  // Its day must exist: "2026-02-31T00:00:00Z" rolls over to 3 March.
  if (date === null || !valid(date) || !realDay(String(value).slice(0, 10))) {
    throw refused(board, field, value);
  }
  return date;
}

/** Milliseconds since 1970 (Lever createdAt). */
export function epochMilliseconds(value: unknown, board: string, field: string): Date | null {
  if (leftOut(value)) return null;
  const date = typeof value === 'number' ? new Date(value) : null;
  if (date === null || !valid(date)) throw refused(board, field, value);
  return date;
}

/** "2026-09-25" names a day that exists: "2026-02-31" would roll over to another one. */
function realDay(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return valid(date) && date.toISOString().slice(0, 10) === text;
}

/** A calendar day, "2026-09-25", read as midnight UTC (Workable published_on). */
export function day(value: unknown, board: string, field: string): Date | null {
  if (leftOut(value)) return null;
  if (typeof value !== 'string' || !DAY.test(value) || !realDay(value)) {
    throw refused(board, field, value);
  }
  return new Date(`${value}T00:00:00Z`);
}
