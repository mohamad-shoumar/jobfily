import { z } from 'zod';
import { AutofillRun } from './autofill.js';

/**
 * The tracker: the jobs a user saved or applied to, and where each stands (/me/applications). A job
 * the user hid ("not for me") never enters it.
 */

export const APPLICATION_STAGES = [
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'closed',
] as const;
export const ApplicationStage = z.enum(APPLICATION_STAGES);
export type ApplicationStage = z.infer<typeof ApplicationStage>;

/**
 * Why a card is closed. `no_reply`: nothing changed for NO_REPLY_DAYS after applying (the worker
 * closes it); `job_closed`: the posting was gone before applying; `not_interested`: the user's choice.
 */
export const CLOSED_REASONS = ['no_reply', 'job_closed', 'not_interested'] as const;
export const ClosedReason = z.enum(CLOSED_REASONS);
export type ClosedReason = z.infer<typeof ClosedReason>;

/** How "applied" was learned: the extension saw the site confirm it, or the user or their assistant said so. */
export const APPLIED_HOW = ['extension', 'by_hand', 'assistant'] as const;
export const AppliedHow = z.enum(APPLIED_HOW);
export type AppliedHow = z.infer<typeof AppliedHow>;

/** An Applied card with no change for this many days is closed as `no_reply`. */
export const NO_REPLY_DAYS = 30;

/** Cards a user may have; one more is 409 `too_many`. */
export const MAX_APPLICATIONS = 2000;

/** One card. */
export const Application = z.object({
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  /** The posting's link; null once the posting is gone. */
  url: z.string().nullable(),
  jobStatus: z.enum(['open', 'closed']),
  arrangement: z.enum(['remote', 'hybrid', 'onsite']).nullable(),
  countries: z.array(z.string()),
  stage: ApplicationStage,
  closedReason: ClosedReason.nullable(),
  savedAt: z.string(),
  appliedAt: z.string().nullable(),
  appliedHow: AppliedHow.nullable(),
  stageChangedAt: z.string(),
  /** The last Autofill of this job's form; null when never run. */
  autofill: AutofillRun.nullable(),
  /** How many answers are kept for this job only; GET /me/applications/:jobId/answers gives them. */
  keptAnswers: z.number().int().min(0),
});
export type Application = z.infer<typeof Application>;

/** GET /me/applications: every card, the last changed first. */
export const ApplicationsResponse = z.object({ applications: z.array(Application) });
export type ApplicationsResponse = z.infer<typeof ApplicationsResponse>;

/**
 * PATCH /me/applications/:jobId: moves a card. `closedReason` goes with stage `closed` only, and is
 * `not_interested` when left out. Moving to `applied` for the first time records when and how.
 */
export const MoveApplication = z
  .object({ stage: ApplicationStage, closedReason: ClosedReason.optional() })
  .refine((m) => m.closedReason === undefined || m.stage === 'closed', {
    message: 'only a closed card has a reason',
    path: ['closedReason'],
  });
export type MoveApplication = z.infer<typeof MoveApplication>;
