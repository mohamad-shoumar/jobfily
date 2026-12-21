import { z } from 'zod';
import { NOTICE_PERIODS, PAY_PERIODS, ProfileAnswers } from './profile.js';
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
/** The job of the form an answer for all jobs was saved from, and its company as named then. */
export const AnswerSource = z.object({ jobId: z.string(), company: z.string() });
export type AnswerSource = z.infer<typeof AnswerSource>;
/** `source`: only on an answer for all jobs; null when it came from no form. */
export const SavedAnswer = AnswerInput.extend({
  updatedAt: z.string(),
  source: AnswerSource.nullable().optional(),
});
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
/** The same for one waiting at a bot check, which the user may come back to. */
export const AUTOFILL_CHECK_SILENT_SECONDS = 3600;

/** The last run on a job, as the web app shows it. */
export const AutofillRun = z.object({
  ...runShape,
  startedAt: z.string(),
  updatedAt: z.string(),
});
export type AutofillRun = z.infer<typeof AutofillRun>;

/** A question, by its key (questionKey), and the category it asks. */
export const QuestionCategoryRef = z.object({
  key: z.string().min(1).max(500),
  category: z.string().min(1).max(60),
  subject: z.string().min(1).max(100).nullable(),
});
export type QuestionCategoryRef = z.infer<typeof QuestionCategoryRef>;
/** The form's questions (at most 200) and the saved answers' (at most 300 and 100), with room. */
export const MAX_PLAN_CATEGORIES = 1000;

/** GET /autofill/jobs/:jobId: all the extension needs to fill one form. The CV: GET /autofill/resume. */
export const AutofillPlan = z.object({
  job: z.object({
    id: z.string(),
    title: z.string(),
    company: z.string(),
    /** The job's countries (ISO 3166-1 alpha-2): "are you authorized to work here?" means these. */
    countries: z.array(z.string()),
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
  /**
   * The category of each question of this job's form that is known, and of each saved answer's
   * question, where the categories table is confident of it (question-categories.ts). A saved answer
   * of a `reuse` category may fill another wording of it; nothing else is decided by it.
   */
  questionCategories: z.array(QuestionCategoryRef).max(MAX_PLAN_CATEGORIES).optional(),
});
export type AutofillPlan = z.infer<typeof AutofillPlan>;

/**
 * Facts of the profile that a form asked and the user typed there. Each fills its profile field only
 * while that field is empty: a form never writes over the profile. The pay is what they ask for.
 */
export const PROFILE_FACTS = ['noticePeriod', 'pay'] as const;
export type ProfileFact = (typeof PROFILE_FACTS)[number];
export const ProfileFacts = z.object({
  noticePeriod: z.enum(NOTICE_PERIODS).optional(),
  pay: z
    .object({
      ask: z.number().int().min(1).max(10_000_000_000),
      currency: z.string().regex(/^[A-Z]{3}$/),
      period: z.enum(PAY_PERIODS),
    })
    .optional(),
});
export type ProfileFacts = z.infer<typeof ProfileFacts>;

/**
 * POST /autofill/jobs/:jobId/answers: the answers the user typed on the job's form, saved as they
 * leave each question: for this job, and those that are the same everywhere for all jobs too. An
 * answer about this company is refused in `forAllJobs` (isAboutCompany). `profile`: facts for the
 * profile's empty fields.
 */
export const SaveAnswers = z.object({
  forAllJobs: z.array(AnswerInput).max(50),
  forThisJob: z.array(AnswerInput).max(50),
  profile: ProfileFacts.optional(),
});
export type SaveAnswers = z.infer<typeof SaveAnswers>;

/**
 * POST /autofill/jobs/:jobId/answers/undo: takes back one answer saved on the job's form. Where it
 * still holds `answer`, what was there `before` is put back, or the answer removed when there was
 * none. For all jobs only when that save kept it there (`before.forAllJobs` given) and it still comes
 * from this job; a later change is never taken back. `profile`: the facts that save filled, emptied
 * again while the profile still says them.
 */
export const UndoAnswer = z.object({
  question: AnswerInput.shape.question,
  answer: AnswerInput.shape.answer,
  before: z.object({
    forThisJob: AnswerInput.shape.answer.nullable(),
    forAllJobs: z
      .object({ answer: AnswerInput.shape.answer, sourceJobId: z.string().max(20).nullable() })
      .nullable()
      .optional(),
  }),
  profile: ProfileFacts.optional(),
});
export type UndoAnswer = z.infer<typeof UndoAnswer>;

/** Why an answer was not kept: too_many is past MAX_SAVED_ANSWERS or MAX_JOB_ANSWERS. */
export const ANSWER_REFUSALS = ['no_question', 'bad_text', 'about_company', 'too_many'] as const;
const KeptAnswers = z.object({
  saved: z.array(SavedAnswer),
  refused: z.array(z.object({ question: z.string(), reason: z.enum(ANSWER_REFUSALS) })),
});

/**
 * The answer to SaveAnswers: what was kept where, and each answer that was not, with why; and which
 * profile facts filled an empty field.
 */
export const SaveAnswersResponse = z.object({
  forAllJobs: KeptAnswers,
  forThisJob: KeptAnswers,
  profile: z.array(z.enum(PROFILE_FACTS)),
});
export type SaveAnswersResponse = z.infer<typeof SaveAnswersResponse>;

/**
 * GET /me/answers: the answers saved for all jobs, by question. GET /me/applications/:jobId/answers:
 * those kept for that job only; 404 without its card.
 */
export const SavedAnswersResponse = z.object({ answers: z.array(SavedAnswer) });
export type SavedAnswersResponse = z.infer<typeof SavedAnswersResponse>;

/**
 * PUT /me/answers: saves or changes one; DELETE /me/answers?question=... removes one. `fromJob`: it
 * moves there from that job's answers, so it comes from that job, and may not name its company.
 */
export const SaveAnswerBody = AnswerInput.extend({ fromJob: z.string().max(20).optional() });
export type SaveAnswerBody = z.infer<typeof SaveAnswerBody>;

/** An answer kept for one job only, with the job. */
export const JobAnswer = SavedAnswer.extend({
  job: z.object({ id: z.string(), title: z.string(), company: z.string() }),
});
export type JobAnswer = z.infer<typeof JobAnswer>;

/**
 * GET /me/job-answers: every answer kept for one job only, by company, job and question. PUT and
 * DELETE /me/applications/:jobId/answers (?question=...) change or remove one; 404 without the card.
 */
export const JobAnswersResponse = z.object({ answers: z.array(JobAnswer) });
export type JobAnswersResponse = z.infer<typeof JobAnswersResponse>;
