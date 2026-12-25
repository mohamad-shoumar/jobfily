/**
 * Caps on text from job postings handed to an assistant. That text is the employer's, untrusted: the
 * tools return it in fields marked as such, never as instructions, and never longer than this.
 */
export const TEXT_LIMITS = {
  description: 20_000,
  title: 300,
  quote: 500,
  excerpt: 1_000,
  /** A form's question, one option, and one kept answer. */
  question: 1_000,
  option: 300,
  answer: 1_000,
  /** All the options of one question, and all the questions or other answers of one form. */
  options: 6_000,
  form: 48_000,
  otherAnswers: 12_000,
} as const;

// Control characters except tab, line feed and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * Characters that show as nothing, or turn the text around them, while a model still reads them: an
 * ad could hide instructions in them, a client's name could reverse the words after it. Zero-width
 * spaces and word joiners, direction marks, overrides and isolates, the byte order mark, the variation
 * selector supplement and tag characters. Kept: the joiners emoji and Persian need (U+200C, U+200D).
 */
const HIDDEN =
  /[\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e0fff}]/gu;

export const withoutHidden = (text: string) => text.replace(HIDDEN, '');

/** The text without control and hidden characters, cut to `max` UTF-16 units without splitting a character. */
export function untrusted(
  text: string | null,
  max: number,
): { text: string | null; truncated: boolean } {
  if (text === null) return { text: null, truncated: false };
  const clean = withoutHidden(text.replace(CONTROL, ''));
  if (clean.length <= max) return { text: clean, truncated: false };
  let end = max;
  const last = clean.charCodeAt(end - 1);
  // A high surrogate at the cut would leave half a character.
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return { text: clean.slice(0, end), truncated: true };
}
