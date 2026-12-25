/**
 * The fields a profile can name (packages/shared FIELDS). The database's CHECK list on
 * profiles.field equals this, and a test compares both with the shared list.
 */
export const PROFILE_FIELDS = [
  'software',
  'sales_marketing',
  'finance',
  'healthcare',
  'arts_media',
  'law',
  'education_social',
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** The fields Joblify lists jobs in today. */
export const SUPPORTED_FIELDS: readonly ProfileField[] = ['software'];

/**
 * Whether a field is one you can wait for: picked, and with no jobs yet. Only then can you ask to be
 * emailed when it opens.
 */
export const isWaitingField = (field: ProfileField | null): field is ProfileField =>
  field !== null && !SUPPORTED_FIELDS.includes(field);
