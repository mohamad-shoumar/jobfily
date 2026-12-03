/**
 * Why a user marked a job "not for me": a short fixed list (data rule 5), equal to the database's
 * CHECK list on hidden_jobs.reason and to the list the web app offers (packages/shared), both
 * compared by tests.
 */
export const HIDE_REASONS = [
  'wrong_role',
  'wrong_level',
  'wrong_place',
  'wrong_stack',
  'company',
  'other',
] as const;
export type HideReason = (typeof HIDE_REASONS)[number];

const MAX_BIGINT = 9223372036854775807n;

/**
 * A job id from a path, as the database's bigint takes it: digits only, no sign or leading zero,
 * from 1 to 2^63 - 1. Anything else is no job (null), so the caller answers 404 before any query,
 * never a database error.
 */
export function jobIdOf(text: string): string | null {
  if (!/^[1-9][0-9]{0,18}$/.test(text)) return null;
  return BigInt(text) <= MAX_BIGINT ? text : null;
}
