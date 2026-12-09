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
