import { normalizeEmail } from './email.js';

/**
 * OWNER_EMAILS as a list: addresses separated by commas, each stored as users.email is (trimmed,
 * lower case), each once. Blanks between commas are skipped, so unset or empty means nobody. Null
 * when one entry is not an address: the whole list is refused rather than read in part.
 */
export function parseOwnerEmails(text: string | undefined): string[] | null {
  const owners: string[] = [];
  for (const entry of (text ?? '').split(',')) {
    if (entry.trim() === '') continue;
    const email = normalizeEmail(entry);
    if (email === null) return null;
    if (!owners.includes(email)) owners.push(email);
  }
  return owners;
}

/** Whether the signed-in user's email is one of the site owners'. */
export function isOwner(email: string, owners: readonly string[]): boolean {
  const normal = normalizeEmail(email);
  return normal !== null && owners.includes(normal);
}
