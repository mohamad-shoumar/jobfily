/** Limits on reading a CV: pages read, and characters kept. */
export const MAX_RESUME_PAGES = 20;
export const MAX_RESUME_TEXT = 30_000;

/** What was read from a PDF, as it came. */
export interface PdfText {
  text: string;
  /** How many pages the PDF has. */
  pages: number;
  /** Whether pages were left unread. */
  cut: boolean;
}

export interface ResumeText {
  text: string;
  pages: number;
  /** Whether some of the CV's text is missing: pages left unread, or the text cut at the limit. */
  truncated: boolean;
}

// Every control character but the line break and the tab.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** Half of a two-part character, on its own. */
const HALF = /\p{Surrogate}/gu;

/**
 * The CV's text as it is given out: tidy lines, at most MAX_RESUME_TEXT characters. With no text at
 * all (a scan is only a picture) it is unreadable.
 */
export function resumeText({ text, pages, cut }: PdfText): ResumeText | 'unreadable' {
  const tidy = text
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, '')
    .replace(HALF, '\ufffd')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (tidy === '') return 'unreadable';
  if (tidy.length <= MAX_RESUME_TEXT) return { text: tidy, pages, truncated: cut };
  // Not in the middle of a character made of two halves.
  const kept = tidy.slice(0, MAX_RESUME_TEXT).replace(/\p{Surrogate}$/u, '');
  return { text: kept, pages, truncated: true };
}
