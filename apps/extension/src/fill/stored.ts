import {
  AnswerInput,
  AUTOFILL_FAILURES,
  AUTOFILL_STATES,
  AutofillPlan,
  FormQuestion,
  ProfileFacts,
} from '@jobfily/shared';
import { z } from 'zod';

/**
 * What a run keeps in chrome.storage.session. The worker and the options page read it through these
 * schemas; the form's page takes the types only, so that its script stays small.
 */

const Page = z.object({
  origin: z.string(),
  filled: z.number(),
  total: z.number(),
  needsYou: z.array(z.object({ id: z.string(), question: z.string(), required: z.boolean() })),
  questions: z.array(FormQuestion),
});
export type Page = z.infer<typeof Page>;

/**
 * One Autofill of one job, kept in storage.session: the service worker writes it, the tab's bar shows
 * it. A content script can read that storage, so nothing secret is in here: no token, profile or CV.
 */
export const Run = z.object({
  /** New for each start, so a message from an earlier try of the same job changes nothing. */
  id: z.string(),
  jobId: z.string(),
  title: z.string(),
  company: z.string(),
  /** Null until the form's tab is open, and once it is closed. */
  tabId: z.number().nullable(),
  /** Which posting it is, on which job site; null until Joblify has said. */
  posting: AutofillPlan.shape.job.pick({ ats: true, externalId: true }).nullable(),
  /** The address of the last page in the tab that was the run's own (place.ts). */
  form: z.string().nullable(),
  /** A page of the form was read: from here on, only the user leads the tab to another site. */
  begun: z.boolean(),
  /** The tab shows a page that is not the run's. */
  away: z.boolean(),
  state: z.enum(AUTOFILL_STATES),
  failure: z.enum(AUTOFILL_FAILURES).nullable(),
  /** Goes up with each Continue filling: the page fills once for each. */
  attempt: z.number(),
  /** While filling: the moment it counts as failed if the page says nothing more. */
  deadline: z.number(),
  reportedAt: z.number(),
  /** The form's pages so far, in order. */
  pages: z.array(Page),
  /** The form goes on after the last page filled. */
  hasNext: z.boolean(),
  /** Asking the user whether their application went through. */
  asking: z.boolean(),
  applied: z.boolean(),
});
export type Run = z.infer<typeof Run>;

/**
 * An answer the user gave on the form, to keep for this job, and for all jobs too when `forAllJobs`;
 * `profile`: facts it gives for the profile's empty fields.
 */
export const ToSave = z.object({
  answer: AnswerInput,
  forAllJobs: z.boolean(),
  profile: ProfileFacts.optional(),
});
export type ToSave = z.infer<typeof ToSave>;

/**
 * What the form's page writes down itself, beside the run: a message to a sleeping worker is lost
 * when the page goes away at once, as it does after a submit click.
 */
export const Note = z.object({
  /** The user's own click on the form's submit button. */
  clickedAt: z.number().nullable(),
  /** The user's last click on a button of the form: the page it leads to is the form's too. */
  wentAt: z.number().nullable(),
  /** They said that the submit did not go through. The site may still say that it did. */
  denied: z.boolean(),
  /** Answers the user left as the page went away: the worker saves them. */
  unsaved: z.array(ToSave).default([]),
});
export type Note = z.infer<typeof Note>;
