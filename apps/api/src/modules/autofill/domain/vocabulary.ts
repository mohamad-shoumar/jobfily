/**
 * The fixed lists of the `autofill_runs` table (migration 0019). Each equals a CHECK list in the
 * database and a list in packages/shared, compared by tests (data rule 5).
 */

export const RUN_STATES = ['filling', 'needs_check', 'filled', 'failed'] as const;
export type RunState = (typeof RUN_STATES)[number];

export const RUN_FAILURES = [
  'job_closed',
  'no_form',
  'sign_in_needed',
  'timed_out',
  'no_access',
  'tab_closed',
  'unexpected',
] as const;
export type RunFailure = (typeof RUN_FAILURES)[number];
