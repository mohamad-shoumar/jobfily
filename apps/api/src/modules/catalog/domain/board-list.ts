import { ATS, type Ats } from './taxonomy.js';

/** One board to load: a company's page on one job site. */
export interface BoardListRow {
  /** The line of the file it came from (the header is line 1). */
  line: number;
  ats: Ats;
  slug: string;
  company: string;
}

/** A line the file could not load, and why. */
export interface RejectedRow {
  line: number;
  reason: string;
}

export type BoardList =
  { ok: true; rows: BoardListRow[]; rejected: RejectedRow[] } | { ok: false; reason: string };

/** The file's first line, exactly. */
export const BOARD_LIST_HEADER = 'ats,slug,company';

/** The longest company name a board list may give. */
export const MAX_COMPANY_LENGTH = 200;

/**
 * Each job site's slug shape: what its public board address takes, checked against real boards.
 * Every site takes letters of both cases, digits and hyphens (`dicefm-careers`, `BOWA` on
 * Greenhouse); Lever and Ashby also take dots (`metaprise.ai`, `mistral.ai`). A slug starts with a
 * letter or digit and never holds `..`, so it can never be a step up the path, and it never holds a
 * slash, space, `?`, `#` or `%`; every reader also encodes it (`encodeURIComponent`). At most 100
 * characters.
 */
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/;
const DOTTED = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/;
export const SLUG_SHAPES: Record<Ats, RegExp> = {
  greenhouse: PLAIN,
  lever: DOTTED,
  ashby: DOTTED,
  workable: PLAIN,
};

/**
 * One CSV line's fields (RFC 4180): a field in double quotes may hold commas, and "" inside it is
 * one quote; spaces around the quotes are dropped. Null when the quotes do not close, or text other
 * than spaces sits next to a quoted field, or a field that is not quoted holds a quote.
 */
export function csvFields(line: string): string[] | null {
  const fields: string[] = [];
  let i = 0;
  for (;;) {
    const comma = line.indexOf(',', i);
    const bare = line.slice(i, comma === -1 ? line.length : comma);
    if (!bare.trimStart().startsWith('"')) {
      if (bare.includes('"')) return null;
      fields.push(bare);
      if (comma === -1) return fields;
      i = comma + 1;
      continue;
    }
    let field = '';
    let at = line.indexOf('"', i) + 1;
    for (;;) {
      const quote = line.indexOf('"', at);
      if (quote === -1) return null;
      field += line.slice(at, quote);
      at = quote + 1;
      if (line[at] !== '"') break;
      field += '"';
      at++;
    }
    const next = line.indexOf(',', at);
    if (line.slice(at, next === -1 ? line.length : next).trim() !== '') return null;
    fields.push(field);
    if (next === -1) return fields;
    i = next + 1;
  }
}

const isAts = (value: string): value is Ats => (ATS as readonly string[]).includes(value);

/** One data line as a board, or why it is refused. */
function readRow(fields: string[]): Omit<BoardListRow, 'line'> | string {
  if (fields.length !== 3) return `expected 3 fields (ats,slug,company), got ${fields.length}`;
  const [atsField, slugField, companyField] = fields.map((f) => f.trim()) as [
    string,
    string,
    string,
  ];
  const ats = atsField.toLowerCase();
  if (!isAts(ats)) return `unknown ats "${atsField}" (one of ${ATS.join(', ')})`;
  if (!SLUG_SHAPES[ats].test(slugField)) return `"${slugField}" is not a ${ats} slug`;
  if (companyField === '') return 'the company is empty';
  if (companyField.length > MAX_COMPANY_LENGTH)
    return `the company is longer than ${MAX_COMPANY_LENGTH} characters`;
  return { ats, slug: slugField, company: companyField };
}

/**
 * Reads a board list: a CSV file whose first line is `ats,slug,company`. Every bad line is refused
 * with its line number and reason (an unknown ats, a slug that is not that site's shape, an empty
 * company, a board listed twice), and the rest are read. Blank lines are skipped. A file with another
 * header reads nothing.
 */
export function parseBoardList(text: string): BoardList {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = (lines[0] ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ',');
  if (header !== BOARD_LIST_HEADER)
    return { ok: false, reason: `the first line must be "${BOARD_LIST_HEADER}"` };

  const rows: BoardListRow[] = [];
  const rejected: RejectedRow[] = [];
  const seen = new Map<string, number>();
  lines.slice(1).forEach((text, index) => {
    const line = index + 2;
    if (text.trim() === '') return;
    const fields = csvFields(text);
    if (fields === null) {
      rejected.push({ line, reason: 'a quoted field is not closed properly' });
      return;
    }
    const row = readRow(fields);
    if (typeof row === 'string') {
      rejected.push({ line, reason: row });
      return;
    }
    const key = `${row.ats}/${row.slug}`;
    const first = seen.get(key);
    if (first !== undefined) {
      rejected.push({ line, reason: `${key} is already on line ${first}` });
      return;
    }
    seen.set(key, line);
    rows.push({ line, ...row });
  });
  return { ok: true, rows, rejected };
}
