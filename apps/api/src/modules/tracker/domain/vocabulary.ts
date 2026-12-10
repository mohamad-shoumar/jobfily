/**
 * The fixed lists of the `applications` table (migration 0017). Each equals a CHECK list in the
 * database and a list in packages/shared, compared by tests (data rule 5).
 */

export const STAGES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'closed'] as const;
export type Stage = (typeof STAGES)[number];

export const CLOSED_REASONS = ['no_reply', 'job_closed', 'not_interested'] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

/** How "applied" was learned. */
export const APPLIED_HOW = ['extension', 'by_hand', 'assistant'] as const;
export type AppliedHow = (typeof APPLIED_HOW)[number];
