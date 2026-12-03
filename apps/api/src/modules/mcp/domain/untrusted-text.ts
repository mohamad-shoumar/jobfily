/**
 * Caps on text from job postings handed to an assistant. That text is the employer's, untrusted: the
 * tools return it in fields marked as such, never as instructions, and never longer than this.
 */
export const TEXT_LIMITS = { description: 20_000, title: 300, quote: 500, excerpt: 1_000 } as const;

// Control characters except tab, line feed and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** The text without control characters, cut to `max` UTF-16 units without splitting a character. */
export function untrusted(
  text: string | null,
  max: number,
): { text: string | null; truncated: boolean } {
  if (text === null) return { text: null, truncated: false };
  const clean = text.replace(CONTROL, '');
  if (clean.length <= max) return { text: clean, truncated: false };
  let end = max;
  const last = clean.charCodeAt(end - 1);
  // A high surrogate at the cut would leave half a character.
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return { text: clean.slice(0, end), truncated: true };
}
