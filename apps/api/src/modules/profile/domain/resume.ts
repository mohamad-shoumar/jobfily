import { createHash } from 'node:crypto';

/** The name a CV gets when the upload names none we can use. */
export const DEFAULT_FILE_NAME = 'cv.pdf';
/** A stored file name is at most this many characters, ".pdf" included. */
export const MAX_FILE_NAME_LENGTH = 200;

/** Every PDF starts with these bytes ("%PDF-", then the version). */
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

/** Whether the bytes start like a PDF. Only the start is read: no PDF library reads the rest yet. */
export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= PDF_MAGIC.length && PDF_MAGIC.equals(bytes.subarray(0, PDF_MAGIC.length));
}

export function sha256Of(bytes: Uint8Array): Buffer {
  return createHash('sha256').update(bytes).digest();
}

/**
 * Control characters (C0, DEL, C1), quotes, and the invisible marks that reverse the direction of
 * text, with which a name ending in ".exe" can be shown as one ending in ".pdf".
 */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f"'`\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The name to keep for an uploaded CV, from the client's X-File-Name header (URI-encoded). A header
 * that is not valid URI encoding is read as it came. Only the base name is kept (no folders), with
 * control characters, quotes and leading dots removed and spaces trimmed; it always ends in ".pdf"
 * and has at most 200 characters. Nothing usable left: "cv.pdf".
 */
export function cleanFileName(header: string | undefined): string {
  if (header === undefined) return DEFAULT_FILE_NAME;
  let name = header;
  try {
    name = decodeURIComponent(header);
  } catch {
    // Not URI-encoded after all: keep the header's own text.
  }
  name = name.split(/[/\\]/).at(-1) ?? '';
  name = name.replace(UNSAFE, '').trim();
  // Dots and an extension alone (".pdf", "..") name nothing.
  if (/^\.*(pdf)?$/i.test(name)) return DEFAULT_FILE_NAME;
  name = name.replace(/^\.+/, '').trim();
  const stem = /\.pdf$/i.test(name) ? name.slice(0, -4) : name;
  const ext = /\.pdf$/i.test(name) ? name.slice(-4) : '.pdf';
  // Characters, not UTF-16 units, so an emoji is never cut in half; the database counts the same way.
  const kept = Array.from(stem)
    .slice(0, MAX_FILE_NAME_LENGTH - ext.length)
    .join('')
    .trimEnd();
  return kept === '' ? DEFAULT_FILE_NAME : `${kept}${ext}`;
}
