import { AUTOFILL_FAILURES, AUTOFILL_STATES, FormQuestion } from '@jobfily/shared';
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

/** One answer the user typed into a field Autofill left empty. */
export const Typed = z.object({
  question: z.string(),
  answer: z.string(),
  /** About this company (isAboutCompany): never saved for all jobs. */
  aboutCompany: z.boolean(),
  /** Where it goes: for all jobs, or for this job only. */
  group: z.enum(['all', 'company']),
  /** Ticked. */
  save: z.boolean(),
});
export type Typed = z.infer<typeof Typed>;

/**
 * What the form's page writes down itself, beside the run: a message to a sleeping worker is lost
 * when the page goes away at once, as it does after a submit click.
 */
export const Note = z.object({
  /** The user's own click on the form's submit button. */
  clickedAt: z.number().nullable(),
  /** Answers to offer to save. */
  typed: z.array(Typed),
  /** The user is done typing: offer now. */
  ready: z.boolean(),
  /** Answers already saved or turned down here: not offered again. */
  settled: z.array(z.string()),
  /** The form's pages (pageKey) whose Next was pressed, so that the walk cannot go in circles. */
  walked: z.array(z.string()),
});
export type Note = z.infer<typeof Note>;
