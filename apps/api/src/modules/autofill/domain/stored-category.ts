import { UNKNOWN_CATEGORY, categoryOf } from '@jobfily/shared';

/** What the categories table says of a question. */
export interface KnownCategory {
  category: string;
  subject: string | null;
  confident: boolean;
}

/**
 * A category as stored, read against today's list: an id taken off the list since is unknown, and
 * never confident. Null for a question not categorised yet.
 */
export function storedCategory(row: {
  category: string | null;
  subject: string | null;
  confident: boolean | null;
}): KnownCategory | null {
  if (row.category === null) return null;
  if (categoryOf(row.category) === null)
    return { category: UNKNOWN_CATEGORY, subject: null, confident: false };
  return { category: row.category, subject: row.subject, confident: row.confident === true };
}
