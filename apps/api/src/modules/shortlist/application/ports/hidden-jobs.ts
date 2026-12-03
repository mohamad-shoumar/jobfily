import type { HideReason } from '../../domain/hidden-jobs.js';

/** Why a job is "not for me". */
export interface JobHide {
  reason: HideReason;
  /** Optional free text; null when none. */
  note: string | null;
}

/** A job the user hid, with what the list of hidden jobs shows. */
export interface HiddenJob extends JobHide {
  jobId: string;
  title: string;
  company: string;
  hiddenAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface HiddenJobs {
  /**
   * Hides the job for the user, or changes the reason and note of one already hidden (keeping when
   * it was first hidden). False when there is no such job.
   */
  hide(userId: string, jobId: string, hide: JobHide, at: Date): Promise<boolean>;
  /** Shows the job again. False when the user had not hidden it. */
  unhide(userId: string, jobId: string): Promise<boolean>;
  /** The user's hidden jobs, newest first. */
  list(userId: string): Promise<HiddenJob[]>;
  /** The ids of the user's hidden jobs: what their shortlist leaves out. */
  jobIds(userId: string): Promise<string[]>;
}
