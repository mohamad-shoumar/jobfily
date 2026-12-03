import { jobIdOf } from '../domain/hidden-jobs.js';
import type { JobDetail, JobDetails } from './ports/job-details.js';

/**
 * One job of the shared catalog in full (the MCP tool get_job). The catalog holds no user data, so
 * any signed-in user may read any job; an id that is no job is not found.
 */
export class GetJob {
  constructor(private readonly jobs: JobDetails) {}

  async execute(
    jobIdText: string,
  ): Promise<{ kind: 'found'; job: JobDetail } | { kind: 'not_found' }> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return { kind: 'not_found' };
    const job = await this.jobs.find(jobId);
    return job ? { kind: 'found', job } : { kind: 'not_found' };
  }
}
