import { capped, replaceBeforeLast } from '../text.js';
import { phraseSet, plain, words } from './words.js';

/**
 * The most company-name characters read; the rest is cut. The longest real name in the 2026-11-28
 * fetch (Greenhouse company_name, 196,272 postings) is 102 characters.
 */
export const MAX_COMPANY_CHARS = 1000;

/** Legal forms, dropped from the end of a name; "and" goes with them ("Zone & Co"). */
const LEGAL = phraseSet(
  'inc|incorporated|llc|llp|ltd|limited|private|gmbh|corp|corporation|co|company|plc|ag|sa|sas|' +
    'bv|nv|ab|oy|pte|pty|srl|spa|and',
);

/**
 * The company part of the dedup key: "Gotion, Inc." and "Gotion" are one company. Reads at most
 * MAX_COMPANY_CHARS characters. Bracketed text goes; the bracket regex runs only up to the last
 * ")", so a "(" that never closes is not scanned to the end again and again.
 */
export function companyKey(company: string): string {
  const name = words(
    replaceBeforeLast(plain(capped(company, MAX_COMPANY_CHARS)), ')', /\([^)]*\)/g, ' ')
      .replace(/\.(?:com|io|ai)\b/g, ' ')
      .replace(/&/g, ' and '),
  );
  while (name.length > 1 && LEGAL.has(name[name.length - 1] ?? '')) name.pop();
  if (name.length > 1 && name[0] === 'the') name.shift();
  return name.join(' ');
}
