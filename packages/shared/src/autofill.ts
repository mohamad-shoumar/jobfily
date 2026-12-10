import { z } from 'zod';
import { ProfileAnswers } from './profile.js';
import { WorkHistory } from './work-history.js';

/**
 * Autofill: the browser extension fills a job's application form from the user's profile, work
 * history, saved answers and CV, and tells Jobfily how it went (ADR 018). It never submits.
 */

/** One question of an application form, as the form asks it. */
export const QUESTION_KINDS = [
  'text',
  'long_text',
  'number',
  'date',
  'yes_no',
  'choice',
  'multi_choice',
  'file',
] as const;
export const FormQuestion = z.object({
  question: z.string().trim().min(1).max(1000),
  kind: z.enum(QUESTION_KINDS),
  required: z.boolean(),
  /** The options of a choice, as shown. */
  options: z.array(z.string().trim().min(1).max(300)).max(300),
});
export type FormQuestion = z.infer<typeof FormQuestion>;

/** A saved answer. An answer to a multi_choice question is its options, one per line. */
export const AnswerInput = z.object({
  question: z.string().trim().min(1).max(1000),
  answer: z.string().trim().min(1).max(5000),
});
export type AnswerInput = z.infer<typeof AnswerInput>;
export const SavedAnswer = AnswerInput.extend({ updatedAt: z.string() });
export type SavedAnswer = z.infer<typeof SavedAnswer>;

export const MAX_SAVED_ANSWERS = 300;
export const MAX_JOB_ANSWERS = 100;

/**
 * filling: the extension is at work. needs_check: the site shows a bot check, which only the user can
 * pass. filled: ready to review and submit. failed: see `failure`.
 */
export const AUTOFILL_STATES = ['filling', 'needs_check', 'filled', 'failed'] as const;
export const AutofillState = z.enum(AUTOFILL_STATES);
export type AutofillState = z.infer<typeof AutofillState>;

export const AUTOFILL_FAILURES = [
  'job_closed',
  'no_form',
  'sign_in_needed',
  'timed_out',
  'no_access',
  'tab_closed',
  'unexpected',
] as const;
export const AutofillFailure = z.enum(AUTOFILL_FAILURES);
export type AutofillFailure = z.infer<typeof AutofillFailure>;

const count = z.number().int().min(0).max(1000);

const runShape = {
  state: AutofillState,
  filled: count,
  total: count,
  /** The questions left for the user, as the form asks them. */
  needsYou: z.array(z.string().trim().min(1).max(1000)).max(100),
  failure: AutofillFailure.nullable(),
};
const failureMatches = (r: { state: AutofillState; failure: AutofillFailure | null }) =>
  (r.state === 'failed') === (r.failure !== null);

/** PUT /autofill/jobs/:jobId/run: what the extension reports as it goes. `questions`: those it saw. */
export const AutofillReport = z
  .object({ ...runShape, questions: z.array(FormQuestion).max(200).optional() })
  .refine(failureMatches, { message: 'a failed run says why, and only a failed one' })
  .refine((r) => r.filled <= r.total, { message: 'filled is at most total' });
export type AutofillReport = z.infer<typeof AutofillReport>;

/** A run that has said nothing for this long while filling is shown as failed (timed_out). */
export const AUTOFILL_SILENT_SECONDS = 120;

/** The last run on a job, as the web app shows it. */
export const AutofillRun = z.object({
  ...runShape,
  startedAt: z.string(),
  updatedAt: z.string(),
});
export type AutofillRun = z.infer<typeof AutofillRun>;

/** GET /autofill/jobs/:jobId: all the extension needs to fill one form. The CV: GET /autofill/resume. */
export const AutofillPlan = z.object({
  job: z.object({
    id: z.string(),
    title: z.string(),
    company: z.string(),
    status: z.enum(['open', 'closed']),
    /** The job site, and the posting's link and id there. */
    ats: z.enum(['greenhouse', 'lever', 'ashby', 'workable']),
    boardSlug: z.string(),
    externalId: z.string(),
    url: z.string(),
  }),
  email: z.string(),
  answers: ProfileAnswers,
  workHistory: WorkHistory,
  /** Answers for any job, and answers for this job only, which come first. */
  savedAnswers: z.array(SavedAnswer),
  jobAnswers: z.array(SavedAnswer),
  resume: z.object({ fileName: z.string(), sizeBytes: z.number().int() }).nullable(),
});
export type AutofillPlan = z.infer<typeof AutofillPlan>;

/**
 * POST /autofill/jobs/:jobId/answers: the answers the user typed and agreed to save, in two groups.
 * An answer about this company is refused in `forAllJobs` (isAboutCompany).
 */
export const SaveAnswers = z.object({
  forAllJobs: z.array(AnswerInput).max(50),
  forThisJob: z.array(AnswerInput).max(50),
});
export type SaveAnswers = z.infer<typeof SaveAnswers>;

/** GET /me/answers: the answers saved for all jobs, by question. */
export const SavedAnswersResponse = z.object({ answers: z.array(SavedAnswer) });
export type SavedAnswersResponse = z.infer<typeof SavedAnswersResponse>;

/** PUT /me/answers: saves or changes one; DELETE /me/answers?question=... removes one. */

/** What the web app and the extension say to each other (chrome.runtime.sendMessage). */
export const ExtensionRequest = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello') }),
  z.object({ type: z.literal('autofill'), jobId: z.string().min(1).max(20) }),
]);
export type ExtensionRequest = z.infer<typeof ExtensionRequest>;
export const ExtensionReply = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.string(), connected: z.boolean() }),
  z.object({ type: z.literal('started') }),
  /** not_connected: the extension is opening Jobfily's sign-in for itself first. */
  z.object({ type: z.literal('refused'), reason: z.enum(['not_connected', 'busy', 'invalid']) }),
]);
export type ExtensionReply = z.infer<typeof ExtensionReply>;
