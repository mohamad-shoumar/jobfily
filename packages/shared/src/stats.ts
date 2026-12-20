import { z } from 'zod';
import { AutofillState } from './autofill.js';
import { ApplicationStage } from './tracker.js';

const Count = z.number().int().nonnegative();

/** Who an assistant connection is: a client's own name is never shown, only one of these. */
export const ASSISTANT_CLIENTS = ['Claude', 'ChatGPT', 'Other'] as const;

/**
 * GET /owner/stats: the whole site's counts, for the owners (OWNER_EMAILS) only. Counts and dates
 * only: nothing names or points to a person. Strict, so a field added by mistake fails the parse.
 */
export const OwnerStatsResponse = z.strictObject({
  signUps: z.strictObject({
    total: Count,
    last7Days: Count,
    last30Days: Count,
    /** The 30 UTC days ending today, oldest first. */
    perDay: z.array(z.strictObject({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), count: Count })),
  }),
  /** Users who finished the welcome steps. */
  welcomeFinished: Count,
  /** Extension connections not revoked with a token that can still be used. */
  extensionsConnected: Count,
  /** Assistant (MCP) connections, the same way, by client. */
  assistantsConnected: z.strictObject({
    total: Count,
    byClient: z.array(z.strictObject({ client: z.enum(ASSISTANT_CLIENTS), count: Count })),
  }),
  /** The last Autofill of each job's card: one per user and job. */
  autofill: z.strictObject({
    total: Count,
    last7Days: Count,
    byState: z.record(AutofillState, Count),
    fieldsFilled: Count,
  }),
  applicationsByStage: z.record(ApplicationStage, Count),
  /** Jobs in the catalog that are open. */
  openJobs: Count,
});
export type OwnerStatsResponse = z.infer<typeof OwnerStatsResponse>;
