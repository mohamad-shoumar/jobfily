/** RFC 5321's limit on a forward path; a longer value is never a deliverable address. */
export const MAX_EMAIL_LENGTH = 254;

/**
 * One local part, one @, a domain with at least one dot that does not end on a dot. No spaces,
 * line breaks or other control characters, quotes, angle brackets, commas or semicolons: an address
 * must never smuggle a second address or a mail header, nor hold a NUL, which Postgres cannot store. The length is checked first, so the pattern only ever reads 254 characters.
 */
const ADDRESS =
  // eslint-disable-next-line no-control-regex
  /^[^\s\u0000-\u001f\u007f@<>()[\]\\,;:"]+@[^\s\u0000-\u001f\u007f@<>()[\]\\,;:"]+\.[^\s\u0000-\u001f\u007f@<>()[\]\\,;:".]+$/;

/**
 * The address as stored: trimmed and lower case, so "Ada@Example.com " and "ada@example.com" are one
 * user. Dots and plus tags are kept: on many providers they are different mailboxes. Null when it
 * is not a usable address.
 */
export function normalizeEmail(input: string): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH) return null;
  return ADDRESS.test(email) ? email : null;
}
