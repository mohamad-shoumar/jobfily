/**
 * The fixed lists of the `applications` table (migration 0017). Each equals a CHECK list in the
 * database and a list in packages/shared, compared by tests (data rule 5). The limits at the end
 * equal those in packages/shared, which domain code does not import.
 */

export const STAGES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'closed'] as const;
export type Stage = (typeof STAGES)[number];

export const CLOSED_REASONS = ['no_reply', 'job_closed', 'not_interested'] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

/** How "applied" was learned. */
export const APPLIED_HOW = ['extension', 'by_hand', 'assistant'] as const;
export type AppliedHow = (typeof APPLIED_HOW)[number];

/** An Applied card nothing has changed on for this many days is closed as `no_reply`. */
export const NO_REPLY_DAYS = 30;

/** An Autofill that has said nothing for this long while filling is shown as timed out. */
export const AUTOFILL_SILENT_SECONDS = 120;
/** The same for one waiting at a bot check, which the user may come back to. */
export const AUTOFILL_CHECK_SILENT_SECONDS = 3600;
