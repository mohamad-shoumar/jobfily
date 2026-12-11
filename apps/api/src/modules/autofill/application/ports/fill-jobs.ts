import type { Ats } from '../../../catalog/domain/taxonomy.js';

/** A job and the one posting of it to apply to. */
export interface FillJob {
  id: string;
  title: string;
  company: string;
  /** ISO codes; ["*"] means open to anywhere; [] not stated. */
  countries: string[];
  status: 'open' | 'closed';
  ats: Ats;
  boardSlug: string;
  externalId: string;
  url: string;
}

/** Port: the catalog, for filling a form. */
export interface FillJobs {
  /**
   * The job with the posting the app shows for it; with none open, the posting that closed last and
   * status `closed`. Null when there is no such job.
   */
  find(jobId: string): Promise<FillJob | null>;
  /** The name of the job's company; null when there is no such job. */
  company(jobId: string): Promise<string | null>;
}
