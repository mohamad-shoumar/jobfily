import type { Arrangement, Level, Role } from '../../../catalog/domain/taxonomy.js';
import type { ShortlistEvidence } from '../../domain/judge.js';

/** One job of the shared catalog in full: its tags, the words behind each, the link and the text. */
export interface JobDetail {
  id: string;
  title: string;
  company: string;
  status: 'open' | 'closed';
  role: Role;
  level: Level | null;
  yearsMin: number | null;
  arrangement: Arrangement | null;
  /** ISO codes; ["*"] means open to anywhere; [] not stated. */
  countries: string[];
  skills: string[];
  evidence: ShortlistEvidence;
  /** The lead posting's link (data rule 2's lead order); null when no posting is open. */
  url: string | null;
  /** The posting's text; null once the job is closed (retention). */
  description: string | null;
  /** The earliest date a board gave for the opening. */
  postedAt: Date | null;
}

/** Port: the catalog's jobs, read one at a time. Shared data, no user in it. */
export interface JobDetails {
  find(jobId: string): Promise<JobDetail | null>;
}
