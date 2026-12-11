/** A job the user hid ("not for me"), with what the list of hidden jobs shows. No reason, no note. */
export interface HiddenJob {
  jobId: string;
  title: string;
  company: string;
  hiddenAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface HiddenJobs {
  /**
   * Hides the job for the user, and takes its card off their tracker while it is only saved; a card
   * past saved stays. Hiding one already hidden keeps when it was first hidden. False when there is
   * no such job.
   */
  hide(userId: string, jobId: string, at: Date): Promise<boolean>;
  /** Shows the job again. False when the user had not hidden it. */
  unhide(userId: string, jobId: string): Promise<boolean>;
  /** The user's hidden jobs, newest first. */
  list(userId: string): Promise<HiddenJob[]>;
  /** The ids of the user's hidden jobs: what their shortlist leaves out. */
  jobIds(userId: string): Promise<string[]>;
}
